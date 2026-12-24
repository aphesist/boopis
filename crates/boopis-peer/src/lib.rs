use std::net::SocketAddr;

pub const ENGINE_LAUNCH_ENV: &str = "BOOPIS_ENGINE_LAUNCH";
pub const MAX_HOPS: usize = 64;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Pinned {
    pub pid: u32,
    pub start: Option<u64>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Rule {
    Ancestry,
    Environment,
    Group,
}

impl Rule {
    #[must_use]
    pub fn word(self) -> &'static str {
        match self {
            Self::Ancestry => "ancestry",
            Self::Environment => "environment",
            Self::Group => "group",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Unproven {
    NoGateway,
    NotFound,
    Unreadable,
    Unsupported,
    Timeout,
}

impl Unproven {
    #[must_use]
    pub fn word(self) -> &'static str {
        match self {
            Self::NoGateway => "no_gateway",
            Self::NotFound => "not_found",
            Self::Unreadable => "unreadable",
            Self::Unsupported => "unsupported",
            Self::Timeout => "lookup_timeout",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Verdict {
    Owner,
    Bot(Rule),
    Unproven(Unproven),
}

impl Verdict {
    #[must_use]
    pub fn is_owner(self) -> bool {
        self == Self::Owner
    }
}

pub trait Table {
    fn holders(&self, client: SocketAddr, server: SocketAddr) -> Result<Vec<u32>, Unproven>;
    fn start(&self, pid: u32) -> Option<u64>;
    fn parent(&self, pid: u32) -> Option<u32>;
    fn has_var(&self, pid: u32, name: &str) -> Option<bool>;
    fn cgroup(&self, pid: u32) -> Option<String>;
}

#[must_use]
pub fn judge(
    table: &dyn Table,
    gateways: &[Pinned],
    host_pid: u32,
    client: SocketAddr,
    server: SocketAddr,
) -> Verdict {
    if gateways.is_empty() {
        return Verdict::Unproven(Unproven::NoGateway);
    }
    let holders = match table.holders(client, server) {
        Ok(h) if !h.is_empty() => h,
        Ok(_) => return Verdict::Unproven(Unproven::NotFound),
        Err(why) => return Verdict::Unproven(why),
    };
    let groups = gateway_groups(table, gateways, host_pid);
    for pid in holders {
        match judge_one(table, gateways, &groups, pid) {
            Verdict::Owner => {}
            other => return other,
        }
    }
    Verdict::Owner
}

fn gateway_groups(table: &dyn Table, gateways: &[Pinned], host_pid: u32) -> Vec<String> {
    let host = table.cgroup(host_pid);
    gateways
        .iter()
        .filter(|g| table.start(g.pid).is_some() && table.start(g.pid) == g.start)
        .filter_map(|g| table.cgroup(g.pid))
        .filter(|c| Some(c) != host.as_ref() && !is_shared_group(c))
        .collect()
}

fn is_shared_group(group: &str) -> bool {
    let last = group.trim_end_matches('/').rsplit('/').next().unwrap_or("");
    group.trim().is_empty()
        || last.is_empty()
        || (last.starts_with("session-") && has_suffix(last, ".scope"))
        || has_suffix(last, ".slice")
}

fn has_suffix(name: &str, suffix: &str) -> bool {
    name.len() > suffix.len() && name.get(name.len() - suffix.len()..) == Some(suffix)
}

fn judge_one(table: &dyn Table, gateways: &[Pinned], groups: &[String], pid: u32) -> Verdict {
    let mut at = pid;
    let mut followed = false;
    for _ in 0..MAX_HOPS {
        if gateways
            .iter()
            .any(|g| g.pid == at && table.start(at).is_some() && table.start(at) == g.start)
        {
            return Verdict::Bot(Rule::Ancestry);
        }
        if at <= 1 {
            followed = true;
            break;
        }
        match table.parent(at) {
            Some(0) => {
                followed = true;
                break;
            }
            Some(parent) if parent != at => at = parent,
            _ => return Verdict::Unproven(Unproven::Unreadable),
        }
    }
    if !followed {
        return Verdict::Unproven(Unproven::Unreadable);
    }
    match table.has_var(pid, ENGINE_LAUNCH_ENV) {
        Some(true) => return Verdict::Bot(Rule::Environment),
        Some(false) => {}
        None => return Verdict::Unproven(Unproven::Unreadable),
    }
    if groups.is_empty() {
        return Verdict::Owner;
    }
    match table.cgroup(pid) {
        Some(group) if groups.contains(&group) => Verdict::Bot(Rule::Group),
        Some(_) => Verdict::Owner,
        None => Verdict::Unproven(Unproven::Unreadable),
    }
}

#[must_use]
pub fn bot_caller(table: &dyn Table, own_marker: bool, own_pid: u32) -> Option<Rule> {
    if own_marker {
        return Some(Rule::Environment);
    }
    let mut at = own_pid;
    for _ in 0..MAX_HOPS {
        match table.parent(at) {
            Some(parent) if parent > 1 && parent != at => at = parent,
            _ => return None,
        }
        if table.has_var(at, ENGINE_LAUNCH_ENV) == Some(true) {
            return Some(Rule::Ancestry);
        }
    }
    None
}

#[must_use]
pub fn this_process_is_a_bot() -> Option<Rule> {
    bot_caller(
        &Os,
        std::env::var_os(ENGINE_LAUNCH_ENV).is_some(),
        std::process::id(),
    )
}

#[derive(Debug, Default, Clone, Copy)]
pub struct Os;

#[cfg(target_os = "linux")]
mod linux;

#[cfg(not(target_os = "linux"))]
impl Table for Os {
    fn holders(&self, _client: SocketAddr, _server: SocketAddr) -> Result<Vec<u32>, Unproven> {
        Err(Unproven::Unsupported)
    }
    fn start(&self, _pid: u32) -> Option<u64> {
        None
    }
    fn parent(&self, _pid: u32) -> Option<u32> {
        None
    }
    fn has_var(&self, _pid: u32, _name: &str) -> Option<bool> {
        None
    }
    fn cgroup(&self, _pid: u32) -> Option<String> {
        None
    }
}

#[cfg(test)]
mod tests;
