//! The tailnet's names (hostile text and a missing command), Docker on a lent computer and waking turned on: command lists built,
//! never run.

use crate::places::install::{Os, Plan, Step, plan_for};
use crate::places::lend::{docker, wol};
use crate::places::yours::tailnet::{Name, parse, read_with};

const GOOD: &str = r#"{"BackendState":"Running","Self":{"HostName":"me","DNSName":"me.tail1.ts.net.","Online":true},
"Peer":{"nodekey:a":{"HostName":"Mac-Mini","DNSName":"mac-mini.tail1.ts.net.","Online":true,"OS":"macOS"},
"nodekey:b":{"HostName":"asleep","DNSName":"asleep.tail1.ts.net.","Online":false},
"nodekey:c":{"HostName":"build-box","DNSName":"build-box.tail1.ts.net.","Online":true}}}"#;

fn name(n: &str, a: &str) -> Name {
    Name {
        name: n.into(),
        address: a.into(),
    }
}

#[test]
fn the_tailnet_offers_the_computers_that_are_on_by_their_names() {
    assert_eq!(
        parse(GOOD),
        vec![
            name("build-box", "build-box.tail1.ts.net"),
            name("mac-mini", "mac-mini.tail1.ts.net")
        ]
    );
}

#[test]
fn hostile_text_offers_nothing_and_never_panics() {
    let long = "a".repeat(64);
    let many: String = (0..500)
        .map(|i| {
            format!(r#""k{i}":{{"HostName":"h{i}","DNSName":"h{i}.t.ts.net.","Online":true}}"#)
        })
        .collect::<Vec<_>>()
        .join(",");
    let deep = format!("{}{}", "[".repeat(5000), "]".repeat(5000));
    let cases = [
        String::new(),
        "null".into(),
        "[]".into(),
        "{".into(),
        deep,
        r#"{"BackendState":"Stopped","Peer":{"k":{"HostName":"x","DNSName":"x.t.ts.net.","Online":true}}}"#.into(),
        r#"{"BackendState":"Running","Peer":[1,2]}"#.into(),
        r#"{"BackendState":"Running","Peer":{"k":7,"j":null,"i":"x"}}"#.into(),
        r#"{"BackendState":"Running","Peer":{"k":{"HostName":5,"DNSName":[],"Online":"true"}}}"#.into(),
        r#"{"BackendState":"Running","Peer":{"k":{"HostName":"a b","DNSName":"a.t.ts.net.","Online":true}}}"#.into(),
        r#"{"BackendState":"Running","Peer":{"k":{"HostName":"a\nb","DNSName":"a.t.ts.net.","Online":true}}}"#.into(),
        r#"{"BackendState":"Running","Peer":{"k":{"HostName":"ok","DNSName":"-x.t.ts.net.","Online":true}}}"#.into(),
        r#"{"BackendState":"Running","Peer":{"k":{"HostName":"ok","DNSName":"x.t.ts.net/../..","Online":true}}}"#.into(),
        r#"{"BackendState":"Running","Peer":{"k":{"HostName":"ok","DNSName":"x;rm.ts.net.","Online":true}}}"#.into(),
        format!(r#"{{"BackendState":"Running","Peer":{{"k":{{"HostName":"{long}","DNSName":"x.ts.net.","Online":true}}}}}}"#),
    ];
    for c in &cases {
        assert!(parse(c).is_empty(), "{}", &c[..c.len().min(80)]);
    }
    // a flood is cut to a few names
    let flood = parse(&format!(
        r#"{{"BackendState":"Running","Peer":{{{many}}}}}"#
    ));
    assert_eq!(flood.len(), 8);
}

#[tokio::test]
async fn a_missing_command_offers_nothing() {
    assert!(
        read_with("boopis-no-such-command-for-a-test")
            .await
            .is_empty()
    );
}

#[cfg(unix)]
#[tokio::test]
async fn a_command_that_prints_without_end_is_cut_off_and_offers_nothing() {
    assert!(read_with("yes").await.is_empty());
    assert!(read_with("false").await.is_empty());
}

fn all(steps: &[Step]) -> String {
    steps
        .iter()
        .map(|s| format!("{} {}", s.program, s.args.join(" ")))
        .collect::<Vec<_>>()
        .join("\n")
}

#[test]
fn docker_on_a_lent_computer_is_the_first_runs_own_plan_for_each_system() {
    let on = |names: &'static [&'static str]| move |n: &str| names.contains(&n);
    let mac = docker::steps(&plan_for(Os::Mac, &on(&["brew"]))).unwrap();
    assert!(
        all(&mac).contains("brew install --cask docker"),
        "{}",
        all(&mac)
    );
    let win = docker::steps(&plan_for(Os::Windows, &on(&["winget"]))).unwrap();
    assert!(
        all(&win).contains("winget install --id Docker.DockerDesktop"),
        "{}",
        all(&win)
    );
    for (manager, package) in [
        ("apt-get", "docker.io"),
        ("dnf", "moby-engine"),
        ("pacman", "docker"),
        ("zypper", "docker"),
    ] {
        let has = move |n: &str| n == manager || n == "pkexec";
        let steps = docker::steps(&plan_for(Os::Linux, &has)).unwrap();
        let text = all(&steps);
        assert_eq!(steps[0].program, "pkexec", "{text}");
        assert!(text.contains(manager) && text.contains(package), "{text}");
        assert!(
            text.contains("systemctl enable --now docker") && text.contains("usermod -aG docker"),
            "{text}"
        );
    }
    // where boopis cannot run it, it says what to do and runs nothing
    assert!(docker::steps(&plan_for(Os::Linux, &|_| false)).is_none());
    assert!(
        docker::steps(&plan_for(Os::Linux, &|n| n == "apt-get")).is_none(),
        "no polkit"
    );
    assert!(docker::steps(&plan_for(Os::Mac, &|_| false)).is_none());
    assert!(docker::steps(&plan_for(Os::Windows, &|_| false)).is_none());
    assert!(matches!(plan_for(Os::Mac, &|_| false), Plan::Manual { .. }));
}

#[test]
fn waking_is_turned_on_through_the_systems_prompt_where_it_can_be() {
    let mac = wol::steps(Os::Mac, None).unwrap();
    assert!(
        all(&mac).contains("pmset -a womp 1")
            && all(&mac).contains("with administrator privileges")
    );
    let linux = wol::steps(Os::Linux, Some("enp3s0")).unwrap();
    assert_eq!(
        linux,
        vec![Step {
            program: "pkexec".into(),
            args: ["ethtool", "-s", "enp3s0", "wol", "g"]
                .map(String::from)
                .to_vec()
        }]
    );
    assert!(wol::steps(Os::Linux, None).is_none());
    for bad in ["", "-s", "a b", "x;y", "averyveryverylongname", "$(id)"] {
        assert!(wol::steps(Os::Linux, Some(bad)).is_none(), "{bad}");
    }
    assert!(wol::steps(Os::Windows, Some("Ethernet")).is_none());
    let ip = r#"[{"ifname":"lo","operstate":"UNKNOWN","link_type":"loopback","addr_info":[{"family":"inet"}]},
{"ifname":"enp3s0","operstate":"UP","link_type":"ether","addr_info":[{"family":"inet6"},{"family":"inet"}]}]"#;
    assert_eq!(wol::ifname(ip).as_deref(), Some("enp3s0"));
    assert_eq!(wol::ifname("not json"), None);
}
