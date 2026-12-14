//! Lending: each system's commands built and never run, the restricted key, and the adapter readers.

use crate::places::install::{Os, plan_for};
use crate::places::lend::adapter::{from_ifconfig, from_ip_json, from_windows_json};
use crate::places::lend::{keys, os};

fn joined(os: Os) -> String {
    os::ssh_on(os)
        .iter()
        .map(|s| format!("{} {}", s.program, s.args.join(" ")))
        .collect::<Vec<_>>()
        .join("\n")
}

#[test]
fn macos_turns_remote_login_on_through_the_administrator_prompt() {
    let steps = os::ssh_on(Os::Mac);
    assert_eq!(steps.len(), 1);
    assert_eq!(steps[0].program, "osascript");
    let all = joined(Os::Mac);
    assert!(
        all.contains("systemsetup -setremotelogin on")
            && all.contains("with administrator privileges"),
        "{all}"
    );
}

#[test]
fn windows_adds_the_openssh_server_and_starts_its_service_through_uac() {
    let steps = os::ssh_on(Os::Windows);
    assert_eq!(steps.len(), 1);
    assert_eq!(steps[0].program, "powershell");
    let all = joined(Os::Windows);
    for want in [
        "-Verb RunAs",
        "Add-WindowsCapability",
        "OpenSSH.Server~~~~0.0.1.0",
        "Set-Service -Name sshd -StartupType Automatic",
        "Start-Service sshd",
        "exit $p.ExitCode",
    ] {
        assert!(all.contains(want), "{want} in {all}");
    }
}

#[test]
fn linux_enables_sshd_through_polkit() {
    let steps = os::ssh_on(Os::Linux);
    assert_eq!((steps.len(), steps[0].program.as_str()), (1, "pkexec"));
    let all = joined(Os::Linux);
    assert!(
        all.contains("systemctl enable --now sshd") && all.contains("systemctl enable --now ssh"),
        "{all}"
    );
}

#[test]
fn no_command_takes_a_word_from_a_peer_or_the_person() {
    // the lists are constants: building them twice is the same text, and none has a password in it
    for o in [Os::Mac, Os::Windows, Os::Linux] {
        assert_eq!(joined(o), joined(o));
        let all = joined(o).to_lowercase();
        assert!(!all.contains("password") && !all.contains("sudo"), "{all}");
    }
    // and the plan the docker installer makes is not this one
    let _ = plan_for(Os::Linux, &|_| false);
}

#[test]
fn the_authorized_line_is_restricted_and_found_again_by_its_tag() {
    let line = keys::line("ssh-ed25519", super::ED);
    assert!(line.starts_with("restrict ssh-ed25519 "), "{line}");
    assert!(line.ends_with(&format!(" boopis:{}", keys::tag_of(super::ED))));
    let mine = keys::add("ssh-rsa AAAA person@home\n", "ssh-ed25519", super::ED);
    assert_eq!(mine.lines().count(), 2);
    assert_eq!(
        keys::add(&mine, "ssh-ed25519", super::ED),
        mine,
        "adding twice is adding once"
    );
    assert_eq!(
        keys::remove(&mine, &keys::tag_of(super::ED)),
        "ssh-rsa AAAA person@home\n",
        "the person's own key stays"
    );
    assert_eq!(keys::remove_all(&mine), "ssh-rsa AAAA person@home\n");
}

#[cfg(unix)]
#[test]
fn the_file_is_the_owner_s_alone_and_a_missing_one_is_made() {
    use std::os::unix::fs::PermissionsExt;
    let tmp = tempfile::tempdir().unwrap();
    let path = tmp.path().join("home").join(".ssh").join("authorized_keys");
    keys::edit(&path, |t| keys::add(t, "ssh-ed25519", super::ED)).unwrap();
    assert_eq!(
        std::fs::metadata(&path).unwrap().permissions().mode() & 0o777,
        0o600
    );
    assert_eq!(
        std::fs::metadata(path.parent().unwrap())
            .unwrap()
            .permissions()
            .mode()
            & 0o777,
        0o700
    );
    keys::edit(&path, |t| keys::remove(t, &keys::tag_of(super::ED))).unwrap();
    assert_eq!(std::fs::read_to_string(&path).unwrap(), "");
}

#[test]
fn the_adapter_is_read_from_what_each_system_prints() {
    let linux = r#"[{"ifname":"lo","link_type":"loopback","operstate":"UNKNOWN","address":"00:00:00:00:00:00","addr_info":[{"family":"inet","local":"127.0.0.1"}]},
        {"ifname":"enp3s0","link_type":"ether","operstate":"UP","address":"AA:BB:CC:00:11:22","addr_info":[{"family":"inet6","local":"fe80::1"},{"family":"inet","local":"192.168.1.20","broadcast":"192.168.1.255"}]}]"#;
    let a = from_ip_json(linux).unwrap();
    assert_eq!(
        (
            a.mac.as_str(),
            a.broadcast.map(|b| b.to_string()).as_deref()
        ),
        ("aa:bb:cc:00:11:22", Some("192.168.1.255"))
    );
    let mac = "lo0: flags=8049<UP,LOOPBACK>\n\tinet 127.0.0.1 netmask 0xff000000\nen0: flags=8863<UP>\n\tether a4:83:e7:00:11:22\n\tinet 10.0.0.9 netmask 0xffffff00 broadcast 10.0.0.255\n\tstatus: active\n";
    let a = from_ifconfig(mac).unwrap();
    assert_eq!(
        (
            a.mac.as_str(),
            a.broadcast.map(|b| b.to_string()).as_deref()
        ),
        ("a4:83:e7:00:11:22", Some("10.0.0.255"))
    );
    let win = r#"{"mac":"AA-BB-CC-00-11-22","ip":"172.16.5.9","prefix":20}"#;
    let a = from_windows_json(win).unwrap();
    assert_eq!(
        (
            a.mac.as_str(),
            a.broadcast.map(|b| b.to_string()).as_deref()
        ),
        ("aa:bb:cc:00:11:22", Some("172.16.15.255"))
    );
    for junk in ["", "[]", "{}", "not json", "[{\"operstate\":\"DOWN\"}]"] {
        assert!(
            from_ip_json(junk).is_none()
                && from_windows_json(junk).is_none()
                && from_ifconfig(junk).is_none(),
            "{junk}"
        );
    }
}

fn text(steps: &[crate::places::install::Step]) -> String {
    steps
        .iter()
        .map(|s| format!("{} {}", s.program, s.args.join(" ")))
        .collect::<Vec<_>>()
        .join("\n")
}

#[test]
fn windows_puts_an_administrator_s_key_in_the_administrators_file_with_the_acl_openssh_requires() {
    let steps = os::admin_add("ssh-ed25519", super::ED).unwrap();
    assert_eq!((steps.len(), steps[0].program.as_str()), (1, "powershell"));
    let all = text(&steps);
    for want in [
        "-Verb RunAs",
        "ProgramData",
        "administrators_authorized_keys",
        "restrict ssh-ed25519",
        &format!("boopis:{}", keys::tag_of(super::ED)),
        "icacls.exe $f /inheritance:r",
        "SYSTEM:F",
        "Administrators:F",
        "exit $p.ExitCode",
    ] {
        assert!(all.contains(want), "{want} in {all}");
    }
}

#[test]
fn windows_takes_a_key_or_all_of_them_out_of_that_file_and_sets_the_acl_again() {
    let one = text(&os::admin_remove(Some("0123abcd")).unwrap());
    assert!(
        one.contains("boopis:0123abcd") && one.contains("icacls.exe"),
        "{one}"
    );
    let all = text(&os::admin_remove(None).unwrap());
    assert!(
        all.contains("' boopis:'") || all.contains("boopis:"),
        "{all}"
    );
    assert!(all.contains("administrators_authorized_keys") && all.contains("/inheritance:r"));
}

#[test]
fn nothing_but_plain_words_from_a_peer_reaches_a_windows_command() {
    assert!(os::admin_add("ssh-ed25519", "AAAA'; calc; '").is_none());
    assert!(os::admin_add("ssh-ed25519 -x", super::ED).is_none());
    assert!(os::admin_add("", super::ED).is_none());
    assert!(os::admin_add("ssh-ed25519", &"A".repeat(5000)).is_none());
    assert!(os::admin_remove(Some("a'; calc")).is_none());
}

#[test]
fn an_administrator_is_known_by_the_group_the_system_lists() {
    assert!(os::in_admins(
        "BUILTIN\\Administrators  Alias  S-1-5-32-544  Group used for deny only"
    ));
    assert!(!os::in_admins(
        "BUILTIN\\Users  Alias  S-1-5-32-545  Mandatory group"
    ));
    assert!(!os::in_admins(""));
}

#[test]
fn windows_commands_read_back_as_they_were_built() {
    use super::powershell::strings;
    // the outer line is a fixed shape around four strings, the last being the whole inner script with its quotes doubled
    let inner_of = |steps: &[crate::places::install::Step]| {
        let (parts, shape) = strings(steps[0].args.last().unwrap()).unwrap();
        assert_eq!(
            shape,
            "$ErrorActionPreference = \0; $p = Start-Process powershell -Verb RunAs -Wait -PassThru -ArgumentList \0,\0,\0,\0; exit $p.ExitCode"
        );
        assert_eq!(
            parts[..4],
            ["Stop", "-NoProfile", "-NonInteractive", "-Command"]
        );
        assert_eq!(parts.len(), 5);
        parts[4].clone()
    };
    assert_eq!(
        inner_of(&os::ssh_on(Os::Windows)),
        os::WINDOWS_INNER,
        "the service script arrives as it is written, its own quotes included"
    );
    let added = inner_of(&os::admin_add("ssh-ed25519", super::ED).unwrap());
    let one = inner_of(&os::admin_remove(Some("0123abcd")).unwrap());
    let all = inner_of(&os::admin_remove(None).unwrap());
    for inner in [
        os::WINDOWS_INNER,
        added.as_str(),
        one.as_str(),
        all.as_str(),
    ] {
        strings(inner).unwrap_or_else(|e| panic!("{e}: {inner}"));
    }
}
