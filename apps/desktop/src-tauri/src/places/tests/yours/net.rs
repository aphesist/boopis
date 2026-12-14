//! "The same network" (the broadcast address and the gateway's MAC), the gateway readers, and "awake" (the pinned host key shows).

use super::wake::free_port;
use super::*;
use crate::places::lend::gateway::{
    from_windows_json, gateway_from_route_get, gateway_from_routes, mac_from_arp, mac_from_neigh,
    valid_mac,
};

#[test]
fn a_gateway_mac_is_a_unicast_address_in_one_of_three_spellings() {
    assert_eq!(
        valid_mac("AA-BB-CC-00-11-22").as_deref(),
        Some("aa:bb:cc:00:11:22")
    );
    assert_eq!(
        valid_mac("0:1a:2b:3:4:5").as_deref(),
        Some("00:1a:2b:03:04:05")
    );
    for bad in [
        "",
        "00:00:00:00:00:00",
        "ff:ff:ff:ff:ff:ff",
        "01:00:5e:00:00:01",
        "aa:bb:cc:00:11",
        "aa:bb:cc:00:11:22:33",
        "aa:bb:cc:00:11:zz",
        "(incomplete)",
        &"aa:".repeat(40),
    ] {
        assert_eq!(valid_mac(bad), None, "{bad}");
    }
}

#[test]
fn the_gateway_is_read_from_what_the_system_prints() {
    let routes = r#"[{"dst":"default","gateway":"10.0.0.1","dev":"wlan0","metric":600},{"dst":"default","gateway":"192.168.1.1","dev":"eth0","metric":100}]"#;
    let gw = gateway_from_routes(routes).unwrap();
    assert_eq!(gw.to_string(), "192.168.1.1", "the least metric");
    let neigh = r#"[{"dst":"192.168.1.1","dev":"eth0","lladdr":"AA:bb:cc:00:11:22","state":["REACHABLE"]},{"dst":"192.168.1.9","lladdr":"de:ad:be:ef:00:01"}]"#;
    assert_eq!(
        mac_from_neigh(neigh, gw).as_deref(),
        Some("aa:bb:cc:00:11:22")
    );
    assert_eq!(
        mac_from_neigh(r#"[{"dst":"192.168.1.1","state":["FAILED"]}]"#, gw),
        None
    );
    assert_eq!(gateway_from_routes("not json"), None);
    let get =
        "   route to: default\ndestination: default\n    gateway: 192.168.1.1\n  interface: en0\n";
    let gw = gateway_from_route_get(get).unwrap();
    assert_eq!(gw.to_string(), "192.168.1.1");
    let arp = "? (192.168.1.1) at 0:1a:2b:3:4:5 on en0 ifscope [ethernet]\n";
    assert_eq!(mac_from_arp(arp, gw).as_deref(), Some("00:1a:2b:03:04:05"));
    assert_eq!(
        mac_from_arp("? (192.168.1.1) at (incomplete) on en0\n", gw),
        None
    );
    assert_eq!(mac_from_arp(arp, "192.168.1.2".parse().unwrap()), None);
    let w = r#"{"mac":"AA-BB-CC-00-11-22"}"#;
    assert_eq!(from_windows_json(w).as_deref(), Some("aa:bb:cc:00:11:22"));
    assert_eq!(from_windows_json(r#"{"mac":null}"#), None);
}

/// This computer on `192.168.1.255` with gateway `mine`, a sleeping lent computer there with gateway `theirs`: what the list says.
async fn power_with(mine: Option<&str>, theirs: Option<&str>) -> String {
    let on = |g| ("aa:bb:cc:00:11:99", "192.168.1.255", g);
    let this = machine_on(Arc::new(FakeSsh::new()), Ok(()), on(mine), ("Asker", 22));
    let asleep = machine_on(
        Arc::new(FakeSsh::new()),
        Ok(()),
        ("aa:bb:cc:00:11:33", "192.168.1.255", theirs),
        ("Sleeper", free_port()),
    );
    let at = open(&asleep).await;
    drive(&asleep, &this, &at, (true, true)).await.0.unwrap();
    let list = this.places.list(&this.root).await;
    let sleeper = list.iter().find(|p| p["label"] == "Sleeper").unwrap();
    sleeper["power"].as_str().unwrap().to_owned()
}

#[tokio::test]
async fn two_networks_with_one_broadcast_address_are_told_apart_by_their_gateways() {
    assert_eq!(
        power_with(Some("aa:aa:aa:00:00:01"), Some("aa:aa:aa:00:00:01")).await,
        "asleep"
    );
    assert_eq!(
        power_with(Some("aa:aa:aa:00:00:01"), Some("bc:bc:bc:00:00:02")).await,
        "off"
    );
    // where either side's gateway is unknown, the broadcast address alone decides, as it did
    assert_eq!(power_with(None, Some("bc:bc:bc:00:00:02")).await, "asleep");
    assert_eq!(power_with(Some("aa:aa:aa:00:00:01"), None).await, "asleep");
    assert_eq!(power_with(None, None).await, "asleep");
}

#[tokio::test]
async fn a_pairing_made_before_the_gateway_was_kept_still_reads() {
    let old = r#"{"os":"linux","mac":"aa:bb:cc:00:11:22","broadcast":"192.168.1.255","addresses":[],"tag":"0a"}"#;
    let p: crate::places::yours::Paired = serde_json::from_str(old).unwrap();
    assert_eq!(p.gateway, None);
}

#[tokio::test]
async fn a_port_that_answers_with_another_host_key_is_not_awake() {
    let up = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let ssh = Arc::new(FakeSsh::new());
    let this = machine_as(
        ssh.clone(),
        Ok(()),
        ("aa:bb:cc:00:11:99", "192.168.1.255"),
        ("Asker", 22),
    );
    let lent = machine_as(
        Arc::new(FakeSsh::new()),
        Ok(()),
        ("aa:bb:cc:00:11:22", "192.168.1.255"),
        ("Friend", up.local_addr().unwrap().port()),
    );
    let at = open(&lent).await;
    drive(&lent, &this, &at, (true, true)).await.0.unwrap();
    let id = Record::load(&this.root).servers[0].id.clone();
    let power = |l: Vec<Value>| l.iter().find(|p| p["label"] == "Friend").unwrap()["power"].clone();
    assert_eq!(power(this.places.list(&this.root).await), "awake");
    // something else answers on that port now, with a key that is not the one pinned
    *ssh.blob.lock().unwrap() = format!("{}m", &ED[..ED.len() - 1]);
    assert_ne!(power(this.places.list(&this.root).await), "awake");
    // a wake does not take the bare connect for the computer being up
    let out = tokio::time::timeout(Duration::from_secs(5), this.places.wake(&this.root, &id)).await;
    assert!(out.unwrap().is_err());
}
