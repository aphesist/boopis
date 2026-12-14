//! Turning waking over the network on, where the system allows it (spec 2d). The commands are built here and run by the installer's
//! runner (the system asks for the password in its own dialog); the tests build each list and never run one.

use serde_json::Value;

use crate::places::install::{Os, Step};

/// macOS: wake for network access, through the system's administrator prompt.
const MAC: &str = r#"do shell script "pmset -a womp 1" with administrator privileges"#;

fn name_ok(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 15
        && !s.starts_with('-')
        && s.chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | ':' | '-'))
}

/// The commands that turn it on, or `None` where boopis cannot (Windows: the adapter's own setting is not scriptable on every
/// adapter; Linux without an adapter's name). Linux's setting lasts until the next start.
#[must_use]
pub fn steps(os: Os, ifname: Option<&str>) -> Option<Vec<Step>> {
    let run = |program: &str, args: &[&str]| Step {
        program: program.to_owned(),
        args: args.iter().map(|a| (*a).to_owned()).collect(),
    };
    match os {
        Os::Mac => Some(vec![run("osascript", &["-e", MAC])]),
        Os::Linux => ifname
            .filter(|n| name_ok(n))
            .map(|n| vec![run("pkexec", &["ethtool", "-s", n, "wol", "g"])]),
        Os::Windows => None,
    }
}

/// From `ip -j addr`: the name of the first Ethernet adapter that is up and has an IPv4 address.
#[must_use]
pub fn ifname(text: &str) -> Option<String> {
    let all: Value = serde_json::from_str(text).ok()?;
    all.as_array()?.iter().find_map(|a| {
        let has4 = a["addr_info"]
            .as_array()?
            .iter()
            .any(|i| i["family"] == "inet");
        (a["operstate"] == "UP" && a["link_type"] == "ether" && has4)
            .then(|| a["ifname"].as_str().map(str::to_owned))?
    })
}

/// This computer's, on Linux.
pub async fn ifname_here() -> Option<String> {
    ifname(&super::adapter::text("ip", &["-j", "addr"]).await?)
}
