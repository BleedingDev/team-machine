//! the one load admission for session placement, heavy placement and the local window grant. each passes its idle floor from machine policy; memory pressure and free disk are judged identically everywhere. demand is sampled busy CPU plus cores held by running windows.
//! load average is ignored here: it counts uninterruptible waits, so on macOS it reads far above real CPU demand. the configured decision command can gate it separately.

use std::path::Path;

use crate::machine::{MachineLoad, MemoryPressureLevel};

const GIB: f64 = 1024.0 * 1024.0 * 1024.0;

#[derive(Debug, Clone, Copy, Default)]
pub struct Reading<'a> {
    pub cpu_idle_percent: Option<f64>,
    pub free_disk_gib: Option<f64>,
    /// the volume `free_disk_gib` was measured on, named in a refusal so a
    /// machine with a separate job volume does not read as its HOME shortfall.
    pub free_disk_volume: Option<&'a Path>,
    pub home_free_disk_gib: Option<f64>,
    /// the volume `home_free_disk_gib` was measured on.
    pub home_free_disk_volume: Option<&'a Path>,
    /// used share of the job volume (`free_disk_volume`) when it is a
    /// different filesystem from HOME; absent when it is HOME's.
    pub external_disk_used_percent: Option<f64>,
    pub memory_pressure: Option<MemoryPressureLevel>,
    pub memory_available_bytes: Option<u64>,
}

impl Reading<'_> {
    pub fn of(load: &MachineLoad) -> Self {
        Self {
            cpu_idle_percent: load.cpu_idle_percent,
            free_disk_gib: load.disk_free_bytes.map(|bytes| bytes as f64 / GIB),
            free_disk_volume: None,
            home_free_disk_gib: load.home_disk_free_bytes.map(|bytes| bytes as f64 / GIB),
            home_free_disk_volume: None,
            external_disk_used_percent: load
                .disk_free_bytes
                .zip(load.external_disk_total_bytes)
                .and_then(|(free, total)| used_percent(free, total)),
            memory_pressure: load.memory_pressure,
            memory_available_bytes: load.memory_available_bytes,
        }
    }
}

#[derive(Debug, Clone, Copy)]
pub struct Floors {
    /// names the idle floor in a refusal, such as "heavy-work".
    pub kind: &'static str,
    pub idle_percent: f64,
    pub free_disk_gib: f64,
    pub home_free_disk_gib: f64,
    /// refuse when an external job volume is at least this full (percent of
    /// its total). 0 turns it off.
    pub max_external_disk_used_percent: f64,
    pub available_memory_mib: u64,
    /// CPU idle a request for every schedulable core needs to start, with no other grant holding cores; absent keeps the noise allowance below.
    pub whole_host_idle_percent: Option<f64>,
}

/// a missing reading is unknown and does not refuse; callers needing a sample check first. an enabled HOME floor requires its own sample so an older peer cannot bypass it.
pub fn blocker(reading: Reading<'_>, floors: Floors) -> Option<String> {
    blocker_with_pressure(reading, floors, MemoryPressureLevel::Warning)
}

pub fn blocker_with_pressure(
    reading: Reading<'_>,
    floors: Floors,
    max_memory_pressure: MemoryPressureLevel,
) -> Option<String> {
    match reading
        .memory_pressure
        .filter(|pressure| *pressure > max_memory_pressure)
    {
        Some(MemoryPressureLevel::Critical) => return Some("memory pressure is critical".into()),
        Some(MemoryPressureLevel::Warning) => return Some("memory pressure is elevated".into()),
        _ => {}
    }
    if floors.available_memory_mib > 0 {
        let Some(available) = reading.memory_available_bytes else {
            return Some("available memory sample is missing".into());
        };
        if available < floors.available_memory_mib.saturating_mul(1024 * 1024) {
            return Some(format!(
                "available memory {} MiB is under the {} MiB {} requirement",
                available / (1024 * 1024),
                floors.available_memory_mib,
                floors.kind
            ));
        }
    }
    if let Some(reason) = disk_blocker(reading, floors) {
        return Some(reason);
    }
    if floors.home_free_disk_gib > 0.0 && reading.home_free_disk_gib.is_none() {
        return Some("HOME free disk sample is missing".into());
    }
    if let Some(idle) = reading.cpu_idle_percent
        && idle < floors.idle_percent
    {
        return Some(format!(
            "CPU idle {idle:.0}% is under the {:.0}% {} floor",
            floors.idle_percent, floors.kind
        ));
    }
    None
}

pub fn disk_blocker(reading: Reading<'_>, floors: Floors) -> Option<String> {
    if let Some(free) = reading.free_disk_gib
        && free < floors.free_disk_gib
    {
        let on = reading
            .free_disk_volume
            .map(|volume| format!(" on {}", volume.display()))
            .unwrap_or_default();
        let (shown, floor) = gib_pair(free, floors.free_disk_gib);
        return Some(format!(
            "free disk {shown} GiB{on} is under the {floor} GiB floor"
        ));
    }
    if floors.max_external_disk_used_percent > 0.0
        && let Some(used) = reading.external_disk_used_percent
        && used >= floors.max_external_disk_used_percent
    {
        let on = reading
            .free_disk_volume
            .map(|volume| format!(" {}", volume.display()))
            .unwrap_or_default();
        return Some(format!(
            "external volume{on} is {used:.1}% used, at or over the {}% cap",
            floors.max_external_disk_used_percent
        ));
    }
    if floors.home_free_disk_gib > 0.0
        && let Some(free) = reading.home_free_disk_gib
        && free < floors.home_free_disk_gib
    {
        let on = reading
            .home_free_disk_volume
            .map(|volume| format!(" on {}", volume.display()))
            .unwrap_or_default();
        let (shown, floor) = gib_pair(free, floors.home_free_disk_gib);
        return Some(format!(
            "HOME free disk {shown} GiB{on} is under the {floor} GiB floor"
        ));
    }
    None
}

/// share of a volume's total bytes not available to the current user.
pub fn used_percent(available: u64, total: u64) -> Option<f64> {
    (total > 0).then(|| 100.0 * total.saturating_sub(available) as f64 / total as f64)
}

/// prints the sample and floor with the fewest decimals (up to three) that keep them apart, so a sample just under a floor never reads as equal; whole numbers stay whole.
pub fn gib_pair(sample: f64, floor: f64) -> (String, String) {
    let Some(places) =
        (0..=3).find(|places| format!("{sample:.places$}") != format!("{floor:.places$}"))
    else {
        return (sample.to_string(), floor.to_string());
    };
    let trimmed = |value: f64| {
        let text = format!("{value:.places$}");
        if text.contains('.') {
            text.trim_end_matches('0').trim_end_matches('.').to_string()
        } else {
            text
        }
    };
    (trimmed(sample), trimmed(floor))
}

const WHOLE_BUDGET_NOISE: f64 = 0.1;

/// cores the machine has minus the larger of sampled busy CPU and cores held by heavy windows: reservations and observed use overlap, so charge the maximum.
pub fn free_cores(load: &MachineLoad, idle_percent: f64) -> f64 {
    let total = load.cores as f64;
    let held = load.windows.map_or(0, |windows| {
        windows
            .heavy_reserved_cores
            .saturating_add(windows.heavy_waiting_cores)
    }) as f64;
    let used = ((100.0 - idle_percent) / 100.0 * total).max(held);
    (total - used).max(0.0)
}

/// the schedulable budget rounded up, matching `heavy_blocker`; a larger request waits forever however idle the host is.
pub fn max_request_cores(total_cores: u64, idle_percent: f64) -> u64 {
    (total_cores as f64 * (1.0 - idle_percent / 100.0)).ceil() as u64
}

#[derive(Debug, Clone, Copy, Default)]
pub struct Capacity {
    pub total_cores: u64,
    pub held_cores: u32,
    pub requested_cores: u32,
}

pub fn available_cores(idle_percent: f64, floors: Floors, capacity: Capacity) -> f64 {
    let total = capacity.total_cores as f64;
    let used = ((100.0 - idle_percent) / 100.0 * total).max(capacity.held_cores as f64);
    (total * (1.0 - floors.idle_percent / 100.0) - used).max(0.0)
}

/// reservations and observed use overlap, so charge the maximum rather than charging running commands twice.
pub fn heavy_blocker(reading: Reading<'_>, floors: Floors, capacity: Capacity) -> Option<String> {
    if let Some(reason) = blocker(reading, floors) {
        return Some(reason);
    }
    if reading.memory_pressure.is_none() {
        return Some("memory pressure sample is missing".into());
    }
    let Some(idle) = reading.cpu_idle_percent.filter(|idle| idle.is_finite()) else {
        return Some("CPU idle sample is missing".into());
    };
    if reading.free_disk_gib.is_none() {
        return Some("free disk sample is missing".into());
    }
    let total = capacity.total_cores as f64;
    let used = ((100.0 - idle) / 100.0 * total).max(capacity.held_cores as f64);
    let available = available_cores(idle, floors, capacity);
    if used >= total && capacity.requested_cores == 0 {
        return Some(format!(
            "CPU {:.0}% busy on {} cores leaves none free for work without a size",
            100.0 - idle,
            capacity.total_cores
        ));
    }
    // a request for the whole schedulable budget can never see all of it free,
    // since some background CPU is always busy. it admits once the budget is
    // quiet to within that noise, instead of waiting forever.
    let budget = total * (1.0 - floors.idle_percent / 100.0);
    // a request larger than the budget never fits, so it keeps its full size.
    // window admission refuses such a request outright (`max_request_cores`).
    let requested = capacity.requested_cores as f64;
    if let Some(start) = floors.whole_host_idle_percent
        && requested >= budget
        && requested <= budget.ceil()
    {
        if capacity.held_cores > 0 {
            return Some(format!(
                "{} cores reserved by other work; a whole-host request starts with none",
                capacity.held_cores
            ));
        }
        if idle < start {
            return Some(format!(
                "CPU {idle:.0}% idle, under the {start:.0}% a whole-host request needs to start"
            ));
        }
        return None;
    }
    let needed = if requested <= budget.ceil() {
        requested.min(budget * (1.0 - WHOLE_BUDGET_NOISE))
    } else {
        requested
    };
    if available < needed {
        return Some(format!(
            "{available:.1} cores free (CPU {:.0}% busy, {} reserved, of {} cores, {:.0}% idle floor), under the {} requested",
            100.0 - idle,
            capacity.held_cores,
            capacity.total_cores,
            floors.idle_percent,
            capacity.requested_cores
        ));
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    fn floors() -> Floors {
        Floors {
            kind: "heavy-work",
            idle_percent: 0.0,
            free_disk_gib: 15.0,
            home_free_disk_gib: 15.0,
            max_external_disk_used_percent: 0.0,
            available_memory_mib: 0,
            whole_host_idle_percent: None,
        }
    }

    #[test]
    fn disk_pressure_names_the_volume_below_its_floor() {
        {
            let job = Path::new("/Volumes/Air-2TB");
            let home = Path::new("/System/Volumes/Data");
            let reason = disk_blocker(
                Reading {
                    free_disk_gib: Some(13.0),
                    free_disk_volume: Some(job),
                    home_free_disk_gib: Some(13.0),
                    home_free_disk_volume: Some(home),
                    ..Default::default()
                },
                floors(),
            )
            .expect("shortfall");
            assert_eq!(
                reason,
                "free disk 13 GiB on /Volumes/Air-2TB is under the 15 GiB floor"
            );
        }

        {
            let job = Path::new("/Volumes/Air-2TB");
            let home = Path::new("/System/Volumes/Data");
            let reason = disk_blocker(
                Reading {
                    free_disk_gib: Some(1_667.0),
                    free_disk_volume: Some(job),
                    home_free_disk_gib: Some(13.0),
                    home_free_disk_volume: Some(home),
                    ..Default::default()
                },
                floors(),
            )
            .expect("home shortfall");
            assert_eq!(
                reason,
                "HOME free disk 13 GiB on /System/Volumes/Data is under the 15 GiB floor"
            );
        }

        {
            const GIB: u64 = 1 << 30;
            let job = Path::new("/Volumes/Air-2TB");
            let capped = Floors {
                max_external_disk_used_percent: 80.0,
                ..floors()
            };
            let external = |available: u64, total: u64| Reading {
                free_disk_gib: Some((available / GIB) as f64),
                free_disk_volume: Some(job),
                external_disk_used_percent: used_percent(available, total),
                ..Default::default()
            };
            assert_eq!(
                disk_blocker(external(400 * GIB, 2_000 * GIB), capped).as_deref(),
                Some("external volume /Volumes/Air-2TB is 80.0% used, at or over the 80% cap")
            );
            // the same 1600 GiB of data on a volume grown to 4000 GiB is judged on the new total.
            assert_eq!(
                disk_blocker(external(2_400 * GIB, 4_000 * GIB), capped),
                None
            );
            assert_eq!(disk_blocker(external(401 * GIB, 2_000 * GIB), capped), None);
            let home_job = Reading {
                external_disk_used_percent: None,
                ..external(100 * GIB, 2_000 * GIB)
            };
            assert_eq!(disk_blocker(home_job, capped), None);
        }
    }

    #[test]
    fn a_whole_host_request_starts_on_the_measured_baseline_with_no_other_grant() {
        // (busy %, cores reserved by others) from the 10-core release gate's refusals on ci-64.
        let gate = |busy: f64, held: u32, requested: u32, start: Option<f64>, disk: f64| {
            heavy_blocker(
                Reading {
                    cpu_idle_percent: Some(100.0 - busy),
                    free_disk_gib: Some(disk),
                    home_free_disk_gib: Some(disk),
                    memory_pressure: Some(MemoryPressureLevel::Normal),
                    ..Default::default()
                },
                Floors {
                    whole_host_idle_percent: start,
                    ..floors()
                },
                Capacity {
                    total_cores: 10,
                    held_cores: held,
                    requested_cores: requested,
                },
            )
        };
        let admitted: Vec<_> = [
            (74.0, 5),
            (54.0, 1),
            (51.0, 0),
            (39.0, 0),
            (33.0, 0),
            (15.0, 0),
        ]
        .into_iter()
        .map(|(busy, held)| gate(busy, held, 10, Some(60.0), 400.0).is_none())
        .collect();
        assert_eq!(admitted, [false, false, false, true, true, true]);
        assert_eq!(
            gate(5.0, 1, 10, Some(60.0), 400.0).as_deref(),
            Some("1 cores reserved by other work; a whole-host request starts with none")
        );
        assert!(
            gate(15.0, 0, 10, Some(60.0), 13.0).is_some(),
            "disk floor still gates"
        );
        assert!(
            gate(15.0, 0, 10, None, 400.0).is_some(),
            "unconfigured hosts keep the 90% bar"
        );
        assert!(
            gate(33.0, 0, 8, Some(60.0), 400.0).is_some(),
            "smaller requests keep their size"
        );
    }
}
