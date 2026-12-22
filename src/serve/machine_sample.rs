use std::sync::Mutex;
use std::time::Duration;

use futures::FutureExt;
use futures::future::{BoxFuture, Shared};
use tokio::time::Instant;

use crate::fleet_state::{AccountQuotas, FleetMachinePolicy, FleetState};
use crate::machine::MachineLoad;

pub(super) const INTERVAL: Duration = Duration::from_secs(15);
const STALE_WHILE_REVALIDATE: Duration = Duration::from_secs(60);
pub(super) const WINDOW_POLL_INTERVAL: Duration = Duration::from_millis(500);

pub(super) type LocalMachineSamples =
    Samples<Option<f64>, Option<(Option<crate::windows::StateStamp>, MachineLoad)>>;
pub(super) type LocalWindowSamples =
    Samples<Option<crate::windows::StateStamp>, Option<crate::machine::WindowSummary>>;
pub(super) type FleetSamples =
    Samples<Option<crate::windows::StateStamp>, Result<FleetState, super::ApiError>>;

pub(super) struct Samples<K, T> {
    latest: Mutex<SampleSlot<K, T>>,
}

struct SampleSlot<K, T> {
    current: Option<Sample<K, T>>,
    refreshing: Option<Sample<K, T>>,
}

impl<K, T> Default for Samples<K, T> {
    fn default() -> Self {
        Self {
            latest: Mutex::new(SampleSlot {
                current: None,
                refreshing: None,
            }),
        }
    }
}

struct Sample<K, T> {
    started_at: Instant,
    key: K,
    read: Shared<BoxFuture<'static, T>>,
}

impl<K: PartialEq, T: Clone + Send + Sync + 'static> Samples<K, T> {
    pub(super) async fn get<F>(&self, key: K, start: impl FnOnce() -> F) -> T
    where
        F: Future<Output = T> + Send + 'static,
    {
        self.get_with_stale(key, false, start).await
    }

    /// Serve a completed sample up to `STALE_WHILE_REVALIDATE` old immediately while
    /// refreshing in the background once `INTERVAL` has elapsed, avoiding periodic
    /// ~1s stalls on `/api/machines` when local load and remote capacity re-sample.
    pub(super) async fn get_stale_while_revalidate<F>(&self, key: K, start: impl FnOnce() -> F) -> T
    where
        F: Future<Output = T> + Send + 'static,
    {
        self.get_with_stale(key, true, start).await
    }

    async fn get_with_stale<F>(&self, key: K, allow_stale: bool, start: impl FnOnce() -> F) -> T
    where
        F: Future<Output = T> + Send + 'static,
    {
        let (read, bg_refresh) = {
            let mut slot = self
                .latest
                .lock()
                .unwrap_or_else(|poison| poison.into_inner());
            if let Some(refreshing) = slot.refreshing.as_ref()
                && refreshing.read.peek().is_some()
            {
                slot.current = slot.refreshing.take();
            }
            if let Some(sample) = slot.current.as_ref()
                && sample.key == key
            {
                let elapsed = sample.started_at.elapsed();
                if sample.read.peek().is_none() || elapsed < INTERVAL {
                    (sample.read.clone(), None)
                } else if allow_stale && elapsed < STALE_WHILE_REVALIDATE {
                    let current_read = sample.read.clone();
                    let bg =
                        if slot.refreshing.as_ref().is_some_and(|pending| {
                            pending.key == key && pending.read.peek().is_none()
                        }) {
                            None
                        } else {
                            let refresh = start().boxed().shared();
                            slot.refreshing = Some(Sample {
                                started_at: Instant::now(),
                                key,
                                read: refresh.clone(),
                            });
                            Some(refresh)
                        };
                    (current_read, bg)
                } else {
                    let read = start().boxed().shared();
                    slot.current = Some(Sample {
                        started_at: Instant::now(),
                        key,
                        read: read.clone(),
                    });
                    slot.refreshing = None;
                    (read, None)
                }
            } else {
                let read = start().boxed().shared();
                slot.current = Some(Sample {
                    started_at: Instant::now(),
                    key,
                    read: read.clone(),
                });
                slot.refreshing = None;
                (read, None)
            }
        };
        if let Some(bg) = bg_refresh {
            tokio::spawn(async move {
                let _ = bg.await;
            });
        }
        read.await
    }

    pub(super) fn invalidate(&self) {
        let mut slot = self
            .latest
            .lock()
            .unwrap_or_else(|poison| poison.into_inner());
        slot.current = None;
        slot.refreshing = None;
    }
}

pub(super) async fn fleet_state(state: super::AppState) -> Result<FleetState, super::ApiError> {
    let machines: Vec<crate::commands::network::MachineInfo> = super::observed_machines(&state)
        .await?
        .into_iter()
        .map(Into::into)
        .collect();
    let observed_at_ms = crate::events::now_ms();
    let config = crate::config_engine::runtime_global_snapshot()?;
    let engine = config.engine.as_ref().map(|engine| &engine.value);
    let empty = crate::config_engine::EngineFile::default();
    let engine = engine.unwrap_or(&empty);
    let window_machines = machines.clone();
    let window = tokio::task::spawn_blocking(move || {
        crate::window_policy::evaluate(
            observed_at_ms,
            &crate::window_policy::observations(&window_machines),
            crate::window_policy::Terms::policy_projection(),
        )
    });
    let policies = machines
        .iter()
        .map(|machine| engine.machine_policy(&machine.machine_id, &machine.label))
        .collect::<Vec<_>>();
    let pools = engine
        .machine_pools
        .keys()
        .cloned()
        .chain(
            engine
                .machines
                .values()
                .filter_map(|entry| entry.pool.clone()),
        )
        .collect();
    let targets = engine.execution_targets.clone();
    let execution_targets = futures::future::join_all(targets.into_iter().map(|(id, target)| {
        tokio::task::spawn_blocking(move || {
            let observation = crate::execution_target::sample_capacity(id.clone(), target);
            (id, observation)
        })
    }));
    let accounts = tokio::task::spawn_blocking(move || {
        crate::accounts::cached_statuses_for_providers(config.as_ref())
            .into_values()
            .flatten()
            .map(Into::into)
            .collect()
    });
    let (targets, accounts, window) = tokio::join!(execution_targets, accounts, window);
    let window = window
        .map_err(anyhow::Error::from)
        .and_then(std::convert::identity)
        .unwrap_or_else(|error| {
            tracing::warn!(%error, "fleet window policy projection failed");
            Default::default()
        });
    let policies = machines
        .iter()
        .zip(policies)
        .map(|(machine, policy)| {
            let id = &machine.machine_id;
            (id.clone(), FleetMachinePolicy::new(policy, window.get(id)))
        })
        .collect();
    Ok(FleetState {
        observed_at_ms: crate::events::now_ms(),
        machines,
        policies,
        pools,
        execution_targets: targets.into_iter().filter_map(Result::ok).collect(),
        account_quotas: accounts.ok().map(|accounts| AccountQuotas {
            machine_id: state.machine_id.to_string(),
            accounts,
        }),
    })
}
