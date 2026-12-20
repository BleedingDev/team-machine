use super::*;
use crate::{
    control,
    crypto::xchacha20_poly1305,
    events::{ActionActor, Event},
};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD as B64};
use tm_machine::crypto::{x25519_public, x25519_shared};

const PREFIX: &str = "team-machine://join#";

#[derive(Serialize, Deserialize)]
pub(super) struct Invitation {
    pub person: String,
    name: String,
    grant: Option<Grant>,
    pub expires: u64,
    private: [u8; 32],
    pending: Option<Pending>,
}

#[derive(Serialize, Deserialize)]
struct Pending {
    device: Device,
    number: u8,
    choices: [u8; 3],
}

impl Invitation {
    pub fn row(&self, id: &str) -> Value {
        json!({"id":id,"name":self.name,"expires":self.expires,"choices":self.pending.as_ref().map(|p|p.choices),"scope":self.grant.as_ref().map(|g|&g.scope)})
    }
}

#[derive(Serialize, Deserialize)]
pub(super) struct Device {
    pub person: String,
    key: [u8; 32],
    clock: u64,
}

#[derive(Serialize, Deserialize)]
struct Link {
    origin: String,
    invite: String,
    owner: [u8; 32],
}

#[derive(PartialEq, Serialize, Deserialize)]
pub(crate) struct Packet {
    id: String,
    pub(crate) public: Option<[u8; 32]>,
    nonce: [u8; 24],
    body: String,
}

fn key(private: &[u8; 32], peer: &[u8; 32], link: &str) -> Result<[u8; 32]> {
    let shared = x25519_shared(private, peer)?;
    ensure!(shared != [0; 32], "invalid peer");
    Ok(crate::cloud_devices::hmac_sha256(
        &shared,
        format!("tm-access-v1:{link}").as_bytes(),
    ))
}

impl Packet {
    fn open(&self, key: &[u8; 32], aad: &str) -> Result<Value> {
        let bytes = xchacha20_poly1305(
            false,
            key,
            &self.nonce,
            &B64.decode(&self.body)?,
            aad.as_bytes(),
        )?;
        Ok(serde_json::from_slice(&bytes)?)
    }
    fn seal(id: String, key: &[u8; 32], aad: &str, value: Value) -> Result<Self> {
        let nonce = rand::random();
        let bytes = xchacha20_poly1305(
            true,
            key,
            &nonce,
            &serde_json::to_vec(&value)?,
            aad.as_bytes(),
        )?;
        Ok(Self {
            id,
            public: None,
            nonce,
            body: B64.encode(bytes),
        })
    }
}

impl Registry {
    pub(super) fn invite(
        &mut self,
        person: String,
        name: String,
        grant: Option<Grant>,
        ttl: u64,
    ) -> Result<Value> {
        let addr = crate::serve::ServeInfo::load()?
            .addr
            .parse::<std::net::SocketAddr>()?;
        let origin = if addr.ip().is_unspecified() {
            crate::commands::connect::live_candidate_urls(addr.port())
                .into_iter()
                .find(|s| {
                    s.strip_prefix("http://")
                        .is_some_and(|a| a.parse::<std::net::SocketAddr>().is_ok())
                })
                .context("no reachable host")?
        } else {
            format!("http://{addr}")
        };
        let invite = id("i");
        let private = rand::random();
        let link = Link {
            origin,
            invite: invite.clone(),
            owner: x25519_public(&private)?,
        };
        self.invitations.retain(|_, i| i.expires > now_ms());
        self.invitations.insert(
            invite.clone(),
            Invitation {
                person,
                name,
                grant,
                private,
                expires: now_ms() + ttl,
                pending: None,
            },
        );
        Ok(json!({"id":invite,"link":format!("{PREFIX}{}",B64.encode(serde_json::to_vec(&link)?))}))
    }

    pub(super) fn approve(&mut self, invite: &str, number: u8) -> Result<Value> {
        let invitation = self
            .invitations
            .remove(invite)
            .context("invitation unavailable")?;
        let pending = invitation.pending.context("no pending device")?;
        if pending.number != number || invitation.expires <= now_ms() {
            return Ok(json!({"approved":false}));
        }
        let person = invitation.person;
        if let Some(mut g) = invitation.grant {
            let live = live()?;
            ensure!(
                g.project_name.is_some() || g.root(&live).is_some(),
                "target unavailable"
            );
            g.positions.clear();
            g.since = now_ms();
            g.capture(&live)?;
            self.grants.push(g);
        }
        self.people.insert(person.clone(), invitation.name);
        self.devices.insert(format!("d_{invite}"), pending.device);
        Ok(json!({"approved":true,"person":person}))
    }
}

pub(crate) fn exchange(packet: Packet) -> Result<(Option<String>, Packet)> {
    let mut catalog = None;
    let _guard = WRITER
        .lock()
        .map_err(|_| anyhow::anyhow!("writer unavailable"))?;
    let mut db = load()?;
    let (key, result) = if let Some(public) = packet.public {
        let invitation = db.invitations.get_mut(&packet.id).context("unavailable")?;
        ensure!(
            invitation.pending.is_none() && invitation.expires > now_ms(),
            "unavailable"
        );
        let k = key(&invitation.private, &public, &packet.id)?;
        ensure!(
            packet.open(&k, &packet.id)? == json!({"op":"join"}),
            "unavailable"
        );
        let number = rand::random_range(10..100);
        let mut choices = BTreeSet::from([number]);
        while choices.len() < 3 {
            choices.insert(rand::random_range(10..100));
        }
        invitation.pending = Some(Pending {
            device: Device {
                person: invitation.person.clone(),
                key: k,
                clock: 0,
            },
            number,
            choices: choices.into_iter().collect::<Vec<_>>().try_into().unwrap(),
        });
        db.commit()?;
        (k, json!({"number":number}))
    } else {
        let (k, person, request) = db.authenticate(&packet)?;
        if request["op"] == "list" {
            catalog = Some(person.clone());
        }
        (k, db.execute(&person, &packet.id, &request)?)
    };
    Ok((
        catalog,
        Packet::seal(packet.id, &key, &B64.encode(packet.nonce), result)?,
    ))
}

#[derive(Serialize, Deserialize)]
struct Membership {
    origin: String,
    device: String,
    key: [u8; 32],
}

pub(crate) fn join(link: &str) -> Result<Value> {
    let link: Link = serde_json::from_slice(
        &B64.decode(
            link.trim()
                .strip_prefix(PREFIX)
                .context("invalid invitation")?,
        )?,
    )?;
    let private = rand::random();
    let k = key(&private, &link.owner, &link.invite)?;
    let mut packet = Packet::seal(link.invite.clone(), &k, &link.invite, json!({"op":"join"}))?;
    packet.public = Some(x25519_public(&private)?);
    let membership = Membership {
        origin: link.origin,
        device: format!("d_{}", link.invite),
        key: k,
    };
    let result = membership.call(packet)?;
    paths::atomic_write_json_private(&paths::state_dir()?.join("membership.json"), &membership)?;
    Ok(result)
}

impl Membership {
    fn addr(&self) -> Result<std::net::SocketAddr> {
        Ok(self
            .origin
            .strip_prefix("http://")
            .context("invalid origin")?
            .parse::<std::net::SocketAddr>()?)
    }
    fn call(&self, packet: Packet) -> Result<Value> {
        let addr = self.addr()?;
        let result: Packet = reqwest::blocking::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(std::time::Duration::from_secs(10))
            .build()?
            .post(format!("http://{addr}/api/access/member"))
            .json(&packet)
            .send()?
            .error_for_status()?
            .json()?;
        result.open(&self.key, &B64.encode(packet.nonce))
    }
}

pub(crate) fn request(mut value: Value) -> Result<Value> {
    let member: Membership = paths::read_json_opt(&paths::state_dir()?.join("membership.json"))?
        .context("no membership")?;
    ensure!(value.is_object(), "invalid request");
    value["clock"] = json!(now_ms());
    member.call(Packet::seal(
        member.device.clone(),
        &member.key,
        &member.device,
        value,
    )?)
}

#[derive(Serialize, Deserialize)]
pub(super) struct Prompt {
    pub device: String,
    person: String,
    pub generation: String,
    target: String,
    run: u64,
    message: String,
    text: String,
    expires: u64,
}

impl Registry {
    fn authenticate(&mut self, packet: &Packet) -> Result<([u8; 32], String, Value)> {
        let device = self.devices.get_mut(&packet.id).context("unavailable")?;
        let k = device.key;
        let request = packet.open(&k, &packet.id)?;
        let clock = request["clock"].as_u64().context("expired")?;
        ensure!(
            clock > device.clock && now_ms().abs_diff(clock) < 30_000,
            "expired"
        );
        device.clock = clock;
        let person = device.person.clone();
        self.save()?;
        Ok((k, person, request))
    }
    fn execute(&mut self, person: &str, device: &str, request: &Value) -> Result<Value> {
        let action = request["op"].as_str().context("unavailable")?;
        let live = live()?;
        if action == "list" {
            let rows: Vec<_> = self
                .grants
                .iter()
                .filter(|g| g.person == person)
                .flat_map(|g| g.rows(&live))
                .map(|mut row| {
                    let obj = row.as_object_mut().unwrap();
                    obj.retain(|key, _| {
                        matches!(
                            key.as_str(),
                            "target" | "title" | "bot" | "state" | "generation" | "level" | "since"
                        )
                    });
                    row
                })
                .collect();
            let invites: Vec<_> = self
                .invitations
                .iter()
                .filter(|(_, i)| i.person == person && i.expires > now_ms())
                .map(|(id, i)| i.row(id))
                .collect();
            return Ok(json!({"grants":rows, "invites":invites}));
        }
        if action == "match" {
            let invite = request["invite"].as_str().context("unavailable")?;
            ensure!(
                self.invitations
                    .get(invite)
                    .is_some_and(|i| i.person == person && i.grant.is_none()),
                "unavailable"
            );
            let number = serde_json::from_value(request["number"].clone())?;
            let result = self.approve(invite, number)?;
            self.commit()?;
            return Ok(result);
        }
        if action == "device" {
            let link = self.invite(
                person.to_owned(),
                self.people[person].clone(),
                None,
                86_400_000,
            )?;
            self.commit()?;
            return Ok(link);
        }
        let grant = self
            .grants
            .iter()
            .find(|g| {
                g.person == person
                    && g.generation == request["generation"]
                    && allows(&g.level, action)
            })
            .context("unavailable")?;
        let r = grant
            .targets(&live)
            .into_iter()
            .find(|r| r.id == request["target"])
            .context("unavailable")?;
        let question = || -> Result<Option<&session::PendingQuestion>> {
            let Some(q) = r
                .pending_question
                .as_ref()
                .filter(|q| !q.approval && q.request_id.is_some() && r.awaiting_answer)
            else {
                return Ok(None);
            };
            let visible = events::read_all_indexed(&r.events_path)?
                .into_iter()
                .find_map(|(seq, event)| {
                    if let Event::State {
                        pending_question: Some(ref reported),
                        ..
                    } = event
                        && reported.request_id == q.request_id
                    {
                        return Some(
                            seq > grant.positions.get(&r.id).copied().unwrap_or_default()
                                && event.ts_ms() > grant.since,
                        );
                    }
                    None
                });
            Ok(visible.is_some_and(|v| v).then_some(q))
        };
        let actor = actor(person, &self.people[person]);
        match action {
            "view" => {
                let from = grant
                    .positions
                    .get(&r.id)
                    .copied()
                    .unwrap_or_default()
                    .max(request["after"].as_u64().unwrap_or_default());
                let mut messages = Vec::new();
                for (seq, event) in events::read_all_indexed(&r.events_path)? {
                    if seq <= from || event.ts_ms() <= grant.since {
                        continue;
                    }
                    let (author, text) = match event {
                        Event::Activity {
                            activity: crate::activity::Activity::AssistantMessage { text, .. },
                            ..
                        } => ("assistant".to_owned(), text),
                        Event::Send {
                            text,
                            actor: Some(a),
                            attachment_ids,
                            ..
                        } if a.speaks_for_a_person() && attachment_ids.is_empty() => {
                            let name = match a {
                                ActionActor::Principal {
                                    label: Some(label), ..
                                } => label,
                                _ => "Owner".to_owned(),
                            };
                            (name, text)
                        }
                        _ => continue,
                    };
                    if crate::share::has_staged_attachment_reference(&text)
                        || text.contains("<Secret")
                    {
                        continue;
                    }
                    messages.push(
                        json!({"seq":seq,"author":author,"text":crate::redaction::redact(&text)}),
                    );
                    if messages.len() == 100 {
                        break;
                    }
                }
                let question = question()?.map(
                    |q| json!({"id":q.request_id,"prompt":crate::redaction::redact(&q.prompt)}),
                );
                Ok(json!({"messages":messages,"question":question}))
            }
            "interrupt" => {
                crate::commands::control_verbs::interrupt_records(
                    &crate::commands::control_verbs::Target::Session(r.id.clone()),
                    std::slice::from_ref(r),
                    &actor,
                    crate::events::ActionCause::ORIGIN_API_INTERRUPT,
                )?;
                Ok(json!({"ok":true}))
            }
            "message" | "answer" => {
                let text = request["text"].as_str().context("missing text")?.trim();
                ensure!(
                    !text.is_empty()
                        && text.len() <= 16384
                        && !text.starts_with(['/', '!'])
                        && !text.chars().any(|c| c.is_control() && c != '\n')
                        && !crate::share::has_staged_attachment_reference(text),
                    "invalid prompt"
                );
                if action == "answer" {
                    let q = question()?.context("no question")?;
                    let question = q.request_id.as_deref().context("no question id")?;
                    ensure!(request["question"] == question, "unavailable");
                    control::answer_shared(&r.id, question, text, actor)?;
                    return Ok(json!({"ok":true}));
                }
                ensure!(self.queue.len() < 128, "queue full");
                let message = id("m");
                self.queue.push(Prompt {
                    device: device.into(),
                    person: person.into(),
                    generation: grant.generation.clone(),
                    target: r.id.clone(),
                    run: r.started_at_ms,
                    message: message.clone(),
                    text: text.into(),
                    expires: now_ms() + 300_000,
                });
                self.save()?;
                let position = self
                    .queue
                    .iter()
                    .filter(|p| p.target == r.id && p.person == person)
                    .count();
                Ok(json!({"queued":message,"position":position}))
            }
            _ => bail!("unavailable"),
        }
    }
}

fn actor(person: &str, name: &str) -> ActionActor {
    ActionActor::Principal {
        actor_kind: crate::authorization::ActorKind::HumanDevice,
        id: person.into(),
        machine_id: None,
        label: Some(name.into()),
    }
}

pub(crate) fn drain() -> Result<()> {
    let Ok(_guard) = WRITER.try_lock() else {
        return Ok(());
    };
    let mut db = load()?;
    if db.queue.is_empty() {
        return Ok(());
    }
    let live = live()?;
    let mut seen = BTreeSet::new();
    let mut i = 0;
    while i < db.queue.len() {
        let p = &db.queue[i];
        let record = db
            .grants
            .iter()
            .find(|g| {
                g.person == p.person && g.generation == p.generation && allows(&g.level, "message")
            })
            .filter(|_| {
                p.expires > now_ms()
                    && db
                        .devices
                        .get(&p.device)
                        .is_some_and(|d| d.person == p.person)
            })
            .and_then(|g| {
                g.targets(&live)
                    .into_iter()
                    .find(|r| r.id == p.target && r.started_at_ms == p.run)
            });
        if let Some(r) = record {
            if !seen.insert(&r.id) || r.state != crate::state::State::Idle || r.awaiting_answer {
                i += 1;
                continue;
            }
            let options = control::InjectSendOptions {
                actor: Some(actor(&p.person, &db.people[&p.person])),
                ..Default::default()
            };
            match control::inject_send(
                &r.id,
                &p.text,
                true,
                None,
                Some(&p.message),
                options,
                r.harness,
            ) {
                Ok(
                    control::SendReply::SubmissionBusy(_)
                    | control::SendReply::HumanInputPending
                    | control::SendReply::PendingStartup,
                ) => {
                    i += 1;
                    continue;
                }
                Ok(control::SendReply::Delivered) => {}
                _ => tracing::warn!(message_id=%p.message,"collaborator delivery failed"),
            }
        }
        db.queue.remove(i);
        db.save()?;
    }
    Ok(())
}

pub(crate) struct View {
    pub target: String,
    packet: Packet,
    request: Value,
    frame: u64,
}

impl View {
    pub fn open(packet: Packet) -> Result<Self> {
        let _writer = WRITER
            .lock()
            .map_err(|_| anyhow::anyhow!("writer unavailable"))?;
        let mut db = load()?;
        let (_, _, request) = db.authenticate(&packet)?;
        ensure!(request["op"] == "view", "unavailable");
        let target = request["target"]
            .as_str()
            .context("unavailable")?
            .to_owned();
        let live = live()?;
        let person = &db.devices[&packet.id].person;
        ensure!(
            db.grants.iter().any(|g| &g.person == person
                && g.generation == request["generation"]
                && allows(&g.level, "view")
                && g.targets(&live).iter().any(|r| r.id == target)),
            "unavailable"
        );
        Ok(Self {
            target,
            packet,
            request,
            frame: 0,
        })
    }

    pub fn next_frame(mut self) -> Result<(Self, Packet)> {
        let mut db = load()?;
        let device = db.devices.get(&self.packet.id).context("unavailable")?;
        let key = device.key;
        let person = device.person.clone();
        let messages = db.execute(&person, &self.packet.id, &self.request)?;
        if let Some(last) = messages["messages"].as_array().and_then(|a| a.last()) {
            self.request["after"] = last["seq"].clone();
        }
        let frame = Packet::seal(
            self.packet.id.clone(),
            &key,
            &format!("stream:{}:{}", B64.encode(self.packet.nonce), self.frame),
            messages,
        )?;
        self.frame += 1;
        Ok((self, frame))
    }
}

pub(crate) async fn subscribe(mut client: axum::extract::ws::WebSocket) -> Result<()> {
    use futures::{SinkExt, StreamExt};
    use tokio_tungstenite::tungstenite::Message;
    let Some(Ok(axum::extract::ws::Message::Text(text))) =
        tokio::time::timeout(std::time::Duration::from_secs(10), client.recv()).await?
    else {
        return Ok(());
    };
    let mut value: Value = serde_json::from_str(&text)?;
    ensure!(value["op"] == "view", "expected view");
    value["clock"] = json!(now_ms());
    let member: Membership = paths::read_json_opt(&paths::state_dir()?.join("membership.json"))?
        .context("no membership")?;
    let packet = Packet::seal(member.device.clone(), &member.key, &member.device, value)?;
    let (mut remote, _) =
        tokio_tungstenite::connect_async(format!("ws://{}/api/access/member", member.addr()?))
            .await?;
    remote
        .send(Message::Text(serde_json::to_string(&packet)?.into()))
        .await?;
    for index in 0u64.. {
        tokio::select! {
            _=client.recv()=>break,
            response=remote.next()=>{
                let Some(Ok(Message::Text(text)))=response else {break};
                let frame:Packet=serde_json::from_str(&text)?;
                let data=frame.open(&member.key,&format!("stream:{}:{index}",B64.encode(packet.nonce)))?;
                client.send(axum::extract::ws::Message::Text(data.to_string().into())).await?;
            }
        }
    }
    Ok(())
}

#[test]
fn revocation_invalidates_encrypted_commands_and_queued_prompts_across_regrant() {
    crate::test_env::with_temp_team_machine_home(|home| {
        let (r, _guard) = session::create_record_full(
            "ab-chat".into(),
            std::process::id(),
            &["codex".into()],
            home.into(),
            "repo".into(),
            crate::harness::Harness::Codex,
            session::SessionKind::Worker,
            session::SessionBinding {
                permissions: Some("global:test".into()),
                ..Default::default()
            },
            None,
        )
        .unwrap();
        let socket = crate::test_env::live_socket(&r.socket_path);
        let mut db = Registry::default();
        db.people.insert("alex".into(), "Alex".into());
        let key = rand::random();
        db.devices.insert(
            "phone".into(),
            Device {
                person: "alex".into(),
                key,
                clock: 0,
            },
        );
        db.commit().unwrap();
        let scope = format!("chat:{}", r.id);
        let grant = |level: &str| {
            apply(
                Edit::Grant {
                    person: "alex".into(),
                    scope: scope.clone(),
                    level: level.into(),
                },
                None,
            )
            .unwrap();
            load().unwrap().grants[0].generation.clone()
        };
        let start = now_ms();
        let send = |generation: &str, n: u64| {
            exchange(Packet::seal("phone".into(),&key,"phone",json!({
            "op":"message","target":r.id,"generation":generation,"clock":start+n,"text":"hello"
        })).unwrap())
        };
        assert!(send(&grant("read"), 1).is_err());
        let write = grant("write");
        send(&write, 2).unwrap();
        assert!(send(&write, 2).is_err());
        assert_eq!(load().unwrap().queue.len(), 1);
        apply(
            Edit::Revoke {
                person: "alex".into(),
                scope: Some(scope.clone()),
            },
            None,
        )
        .unwrap();
        assert!(load().unwrap().queue.is_empty());
        assert!(send(&write, 3).is_err());
        let fresh = grant("write");
        assert!(send(&write, 4).is_err());
        send(&fresh, 5).unwrap();
        apply(
            Edit::Revoke {
                person: "phone".into(),
                scope: None,
            },
            None,
        )
        .unwrap();
        assert!(load().unwrap().queue.is_empty());
        assert!(send(&fresh, 6).is_err());
        crate::test_env::close_socket(&r.socket_path);
        socket.join().unwrap();
    })
}
