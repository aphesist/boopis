//! What the places look like to the window: the container place's entry, and the list.

use serde_json::{Value, json};

use super::{CONTAINER, HERE, HostKey, IMAGE, Key, Record, install, preferred};

impl Record {
    /// Where `name` works and what it keeps: `{place, uses_default, project, waiting_for}`. A bot with no entry works on this
    /// computer; `waiting_for` is the place it goes to once that can take bots (null when it waits for none).
    #[must_use]
    pub fn bot_view(&self, name: &str, runtime: bool) -> Value {
        let a = self.bots.get(name).cloned().unwrap_or_default();
        let place = if a.place.is_empty() { HERE } else { &a.place };
        json!({
            "place": place,
            // a bot shows "Uses the default" only while it really works where the default is
            "uses_default": a.follows_default && place == self.default_place(runtime),
            "project": a.project.as_ref().filter(|_| place == CONTAINER),
            "waiting_for": a.waiting,
            "move_failed": a.move_failed.as_ref().filter(|_| a.waiting.is_some()),
        })
    }

    /// The bots that wait for `place` to take bots, by name.
    #[must_use]
    pub fn waiting_for(&self, place: &str) -> Vec<String> {
        self.bots
            .iter()
            .filter(|(_, a)| a.waiting.as_deref() == Some(place))
            .map(|(n, _)| n.clone())
            .collect()
    }
}

/// What the container place is on this computer.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ContainerState {
    /// No container runtime is there.
    Absent,
    /// A runtime is there but does not answer (its engine is not running).
    Stopped {
        /// `Docker` or `Podman`.
        runtime: String,
    },
    /// The runtime (`Docker`, `Podman`) answers; `image` says whether the image is here.
    Present {
        /// `Docker` or `Podman`.
        runtime: String,
        /// The image is here already.
        image: bool,
        /// It is being fetched now.
        downloading: bool,
    },
}

impl ContainerState {
    /// A runtime answers.
    #[must_use]
    pub const fn answers(&self) -> bool {
        matches!(self, Self::Present { .. })
    }
}

/// The container place's entry: "This computer" to the person, whatever runs it (REPASS rule 2; the runtime is named in
/// `runtime`, for the details only).
fn container_entry(
    record: &Record,
    container: &ContainerState,
    setup: &install::Setup,
    installs: &str,
) -> Value {
    use install::Setup;
    let mut v = json!({
        "id": CONTAINER, "kind": "container", "label": "This computer", "hint": "Uses your own computer's power.",
        "recommended": true, "image": IMAGE, "bots": record.bots_on(CONTAINER),
    });
    let state = match (container, setup) {
        (_, Setup::Running) => "installing",
        (
            ContainerState::Present {
                downloading: true, ..
            },
            _,
        ) => "downloading",
        (ContainerState::Present { image: true, .. }, _) => "ready",
        (ContainerState::Present { .. }, _) => "download",
        (ContainerState::Stopped { .. }, _) => "stopped",
        (_, Setup::Restart(_)) => "restart",
        (ContainerState::Absent, Setup::Failed(_)) => "install_failed",
        (ContainerState::Absent, Setup::Manual { .. }) => "manual",
        (ContainerState::Absent, Setup::Idle) => "needs_runtime",
    };
    v["state"] = json!(state);
    match container {
        ContainerState::Present { runtime, .. } | ContainerState::Stopped { runtime } => {
            v["runtime"] = json!(runtime);
        }
        ContainerState::Absent => v["installs"] = json!(installs),
    }
    match setup {
        Setup::Failed(reason) => v["reason"] = json!(reason),
        Setup::Restart(reason) => v["reason"] = json!(*reason),
        Setup::Manual { how, page } => {
            v["reason"] = json!(how);
            if let Some(page) = page {
                v["page"] = json!(page);
            }
        }
        _ => {}
    }
    v
}

/// The places, This computer (the container) first, `here` last and `hidden`; `default` marks where new bots go.
#[must_use]
pub fn view(
    record: &Record,
    container: &ContainerState,
    setup: &install::Setup,
    installs: &str,
) -> Vec<Value> {
    let default = record.default_place(container.answers()).to_owned();
    let mut out = vec![container_entry(record, container, setup, installs)];
    out.push(json!({
        "id": HERE, "kind": "here", "label": "Directly on this computer",
        "hint": "No container: the bot works straight on your files.", "state": "ready", "hidden": true,
        "bots": record.bots_on(HERE),
    }));
    for s in &record.servers {
        let mut v = json!({
            "id": s.id, "kind": "server", "label": s.name, "hint": format!("{}@{}", s.user, s.host),
            "host": s.host, "port": s.port, "user": s.user, "folder": s.folder, "state": s.state(),
            "reason": s.tested.as_ref().and_then(|t| t.reason.clone()),
            "fingerprint": preferred(if s.trusted.is_empty() { &s.seen } else { &s.trusted }).and_then(HostKey::fingerprint),
            "tested_at": s.tested.as_ref().map(|t| t.at.clone()),
            "set_up": s.set_up.is_some(),
            "yours": s.paired.is_some(),
            "paired_at": s.paired.as_ref().and_then(|p| p.at.clone()),
            "bots": record.bots_on(&s.id),
        });
        if s.unfinished && s.set_up.is_none() {
            // not a place yet: listed so it can be finished (added again) or removed, never offered
            v["state"] = json!("unfinished");
            v["unfinished"] = json!(true);
        }
        if let Some(up) = &s.set_up {
            // a server boopis set up runs the engine: it takes bots as one that was added by its access key does
            v["engine"] = json!(true);
            v["hint"] = json!("Always on");
            v["plugin"] = json!(up.plugin);
        }
        if let Key::Made { public, .. } = &s.key {
            v["public_key"] = json!(public);
        }
        out.push(v);
    }
    out.extend(
        record
            .engines
            .iter()
            .map(|e| super::engine::view_of(e, record)),
    );
    for p in &mut out {
        p["default"] = json!(p["id"] == default.as_str());
        let id = p["id"].as_str().unwrap_or_default().to_owned();
        p["waiting"] = json!(record.waiting_for(&id));
        p["move_failed"] = json!(
            record
                .waiting_for(&id)
                .into_iter()
                .filter(|n| record.bots[n].move_failed.is_some())
                .collect::<Vec<_>>()
        );
    }
    out
}

/// Whether a bot may be sent to the place with this view's `state` now.
#[must_use]
pub fn usable(state: &str) -> bool {
    matches!(state, "ready" | "download" | "downloading" | "ok")
}

/// Whether the onboarding offers this place: This computer in any state, a server that can take a bot, never `here`.
#[must_use]
pub fn offerable(p: &Value) -> bool {
    p["hidden"] != true && (p["id"] == CONTAINER || usable(p["state"].as_str().unwrap_or_default()))
}

impl super::Server {
    /// Its line in a `known_hosts` file (`[host]:port` off port 22), one per trusted key.
    #[must_use]
    pub fn known_hosts(&self) -> String {
        let name = if self.port == 22 {
            self.host.clone()
        } else {
            format!("[{}]:{}", self.host, self.port)
        };
        self.trusted.iter().fold(String::new(), |mut out, k| {
            use std::fmt::Write as _;
            let _ = writeln!(out, "{name} {} {}", k.kind, k.blob);
            out
        })
    }

    /// Whether a bot of the engine here may work on it now: tested and passing, not unfinished, and not a server whose own engine
    /// runs bots (a shell there as the engine's user would see the keys of its bots; such a server takes a bot whole).
    #[must_use]
    pub fn takes_bots(&self) -> bool {
        !self.unfinished && self.set_up.is_none() && self.state() == "ok"
    }
}
