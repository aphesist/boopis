//! This computer as a container: the runtime found, installed, the default and a bot's project folder.

use super::*;

pub(super) fn entry(v: &[Value], id: &str) -> Value {
    v.iter().find(|p| p["id"] == id).cloned().unwrap()
}

#[test]
fn a_version_1_record_is_read_as_it_is_and_new_bots_keep_going_where_they_went() {
    let tmp = tempfile::tempdir().unwrap();
    let path = file(tmp.path());
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(
        &path,
        r#"{"version":1,"default":"here","servers":[],"bots":{"kai":{"place":"here"},"lia":{"place":"container"}}}"#,
    )
    .unwrap();
    let r = Record::load(tmp.path());
    assert_eq!((r.version, r.default.as_deref()), (2, Some(HERE)));
    // the bots stay where they were, and none of them says it uses the default
    assert_eq!(r.bots["kai"].place, HERE);
    assert!(!r.bots["kai"].follows_default && r.bots["kai"].project.is_none());
    assert_eq!(r.bots["lia"].place, CONTAINER);
    assert_eq!(r.bot_view("lia", true)["uses_default"], false);
    // a version 1 server default is kept
    std::fs::write(&path, r#"{"version":1,"default":"server-x"}"#).unwrap();
    assert_eq!(
        Record::load(tmp.path()).default.as_deref(),
        Some("server-x")
    );
}

#[test]
fn the_default_is_containers_while_a_runtime_answers_and_this_computer_otherwise() {
    let r = Record::default();
    assert_eq!(r.default_place(true), CONTAINER);
    assert_eq!(r.default_place(false), HERE);
    let r = Record {
        default: Some("server-x".into()),
        ..Record::default()
    };
    assert_eq!(r.default_place(true), "server-x");
}

#[tokio::test]
async fn working_directly_is_never_the_default_once_containers_answer() {
    let f = fixture_with(FakeContainers::new(Detected::Ready(docker())));
    let e = f.places.set_default(&f.root, HERE).await.unwrap_err();
    assert!(e.to_string().contains("Containers are ready"), "{e}");
    let f = fixture();
    f.places.set_default(&f.root, HERE).await.unwrap();
    assert_eq!(Record::load(&f.root).default.as_deref(), Some(HERE));
    // containers with no runtime are refused in words
    let e = f.places.set_default(&f.root, CONTAINER).await.unwrap_err();
    assert!(e.to_string().contains("needs containers"), "{e}");
}

#[tokio::test]
async fn a_new_bot_works_in_a_container_when_one_answers_and_changing_the_default_moves_no_bot() {
    let f = fixture_with(FakeContainers::new(Detected::Ready(docker())));
    *f.containers.image.lock().unwrap() = true;
    assert_eq!(
        adopt_default(&f.engine, &f.layout, &*f.containers, "kai").await,
        None
    );
    let a = Record::load(&f.root).bots["kai"].clone();
    assert_eq!((a.place.as_str(), a.follows_default), (CONTAINER, true));
    let home = f.layout.home("kai").unwrap();
    assert_eq!(
        f.engine.get(&home, "terminal.backend"),
        Some(json!("docker"))
    );
    assert_eq!(
        Record::load(&f.root).bot_view("kai", true)["uses_default"],
        true
    );
    // another default: kai is not moved, and does not say it uses the default
    let v = f.places.add_server(&f.root, &form("vps")).await.unwrap();
    f.places
        .set_default(&f.root, v["id"].as_str().unwrap())
        .await
        .unwrap();
    assert_eq!(Record::load(&f.root).bots["kai"].place, CONTAINER);
    assert_eq!(
        f.engine.get(&home, "terminal.backend"),
        Some(json!("docker"))
    );
    assert_eq!(
        Record::load(&f.root).bot_view("kai", true)["uses_default"],
        false
    );
    // a bot told to use the default is marked again
    follow(&f.root, "kai").unwrap();
    assert!(Record::load(&f.root).bots["kai"].follows_default);
}

#[tokio::test]
async fn with_no_runtime_a_new_bot_works_on_this_computer() {
    let f = fixture();
    assert_eq!(
        adopt_default(&f.engine, &f.layout, &*f.containers, "kai").await,
        None
    );
    assert_eq!(Record::load(&f.root).bots["kai"].place, HERE);
    // the person chose containers before one was there: the bot is not sent to a place that cannot take it
    Record::update(&f.root, |r| {
        r.default = Some(CONTAINER.to_owned());
        Ok(())
    })
    .unwrap();
    assert_eq!(
        adopt_default(&f.engine, &f.layout, &*f.containers, "lia").await,
        None
    );
    assert_eq!(Record::load(&f.root).bots["lia"].place, HERE);
}

#[tokio::test]
async fn a_bots_one_project_folder_is_written_into_its_own_container_settings_only() {
    let f = fixture_with(FakeContainers::new(Detected::Ready(docker())));
    let project = tempfile::tempdir().unwrap();
    let want = std::fs::canonicalize(project.path()).unwrap();
    let want = want.to_string_lossy().into_owned();
    // not in a container: refused
    let e = f
        .places
        .set_project(
            &f.engine,
            &f.layout,
            "kai",
            Some(&want),
            None,
            Path::new("/nowhere"),
        )
        .await
        .unwrap_err();
    assert!(e.to_string().contains("only on This computer"), "{e}");
    assign(&f.engine, &f.layout, "kai", CONTAINER)
        .await
        .unwrap();
    assign(&f.engine, &f.layout, "lia", CONTAINER)
        .await
        .unwrap();
    let v = f
        .places
        .set_project(
            &f.engine,
            &f.layout,
            "kai",
            Some(&want),
            None,
            Path::new("/nowhere"),
        )
        .await
        .unwrap();
    assert_eq!(v["bot"]["project"], json!(want));
    let (kai, lia) = (f.layout.home("kai").unwrap(), f.layout.home("lia").unwrap());
    let list = f.engine.get(&kai, "terminal.docker_volumes").unwrap();
    let list: Vec<String> = serde_json::from_str(list.as_str().unwrap()).unwrap();
    assert_eq!(list, vec![format!("{want}:/project")]);
    assert!(
        !list[0].contains(":/workspace"),
        "the engine's own workspace stays"
    );
    assert_eq!(f.engine.get(&lia, "terminal.docker_volumes"), None);
    // it stays through a move that keeps the container, and goes when the bot leaves it
    assign(&f.engine, &f.layout, "kai", CONTAINER)
        .await
        .unwrap();
    assert_eq!(
        Record::load(&f.root).bots["kai"].project.as_deref(),
        Some(want.as_str())
    );
    assert!(f.engine.get(&kai, "terminal.docker_volumes").is_some());
    // it leaves the engine's settings with the container but stays in the record, and returns with the container
    assign(&f.engine, &f.layout, "kai", HERE).await.unwrap();
    assert_eq!(f.engine.get(&kai, "terminal.docker_volumes"), None);
    assert_eq!(
        Record::load(&f.root).bots["kai"].project.as_deref(),
        Some(want.as_str())
    );
    assert!(f.places.bot_state(&f.root, "kai").await["bot"]["project"].is_null());
    assign(&f.engine, &f.layout, "kai", CONTAINER)
        .await
        .unwrap();
    let back = f.engine.get(&kai, "terminal.docker_volumes").unwrap();
    assert!(back.as_str().unwrap().contains(&format!("{want}:/project")));
    // taken away
    assign(&f.engine, &f.layout, "kai", CONTAINER)
        .await
        .unwrap();
    f.places
        .set_project(
            &f.engine,
            &f.layout,
            "kai",
            Some(&want),
            None,
            Path::new("/nowhere"),
        )
        .await
        .unwrap();
    let v = f
        .places
        .set_project(
            &f.engine,
            &f.layout,
            "kai",
            None,
            None,
            Path::new("/nowhere"),
        )
        .await
        .unwrap();
    assert_eq!(v["bot"]["project"], Value::Null);
    assert_eq!(f.engine.get(&kai, "terminal.docker_volumes"), None);
}

#[test]
fn the_engine_s_order_finds_docker_then_podman_then_the_fixed_places() {
    let on = |names: &'static [&'static str]| {
        move |n: &str| names.contains(&n).then(|| format!("/x/{n}"))
    };
    assert_eq!(
        pick(&on(&["podman", "docker"]), &[]).as_deref(),
        Some("/x/docker")
    );
    assert_eq!(pick(&on(&["podman"]), &[]).as_deref(), Some("/x/podman"));
    assert_eq!(
        pick(
            &on(&["/opt/homebrew/bin/docker"]),
            &["/usr/local/bin/docker", "/opt/homebrew/bin/docker"]
        )
        .as_deref(),
        Some("/x//opt/homebrew/bin/docker")
    );
    assert_eq!(pick(&on(&[]), &["/usr/local/bin/docker"]), None);
    assert_eq!(runtime_name("/usr/bin/podman"), "Podman");
    assert_eq!(runtime_name("C:\\bin\\podman.exe"), "Podman");
    assert_eq!(runtime_name("/Users/x/.orbstack/bin/docker"), "Docker");
}

#[test]
fn each_system_s_install_is_built_and_none_carries_a_password() {
    let has = |names: &'static [&'static str]| move |n: &str| names.contains(&n);
    let steps = |p: Plan| match p {
        Plan::Run { steps, .. } => steps,
        Plan::Manual { .. } => panic!("expected a run"),
    };
    let w = steps(plan_for(Os::Windows, &has(&["winget"])));
    assert_eq!(
        (w[0].program.as_str(), w[0].args[2].as_str()),
        ("winget", "Docker.DockerDesktop")
    );
    assert!(w[0].args.contains(&"--silent".to_owned()));
    for (m, pkg) in [
        ("apt-get", "docker.io"),
        ("dnf", "moby-engine"),
        ("pacman", "docker"),
        ("zypper", "docker"),
    ] {
        let names: &'static [&'static str] = Box::leak(vec![m, "pkexec"].into_boxed_slice());
        let l = steps(plan_for(Os::Linux, &has(names)));
        assert_eq!(
            (l[0].program.as_str(), l[0].args[0].as_str()),
            ("pkexec", "sh")
        );
        let script = &l[0].args[2];
        assert!(
            script.starts_with(&format!("{m} ")) && script.contains(pkg),
            "{script}"
        );
        assert!(script.contains("systemctl enable --now docker"), "{script}");
        assert!(script.contains("usermod -aG docker"), "{script}");
    }
    // macOS: Homebrew's cask, found on the path or at a standard prefix
    for b in ["brew", "/opt/homebrew/bin/brew", "/usr/local/bin/brew"] {
        let names: &'static [&'static str] = Box::leak(vec![b].into_boxed_slice());
        let m = steps(plan_for(Os::Mac, &has(names)));
        // a Terminal window with one fixed command: brew's prompt needs a terminal, and boopis passes nothing into it
        assert_eq!(m[0].program, "osascript");
        assert_eq!(m[0].args, ["-e", MAC_TERMINAL]);
        assert!(MAC_TERMINAL.contains("do script \"brew install --cask docker\""));
    }
    // nothing the installer is given is a way to type a password
    for p in [
        plan_for(Os::Windows, &has(&["winget"])),
        plan_for(Os::Linux, &has(&["apt-get", "pkexec"])),
        plan_for(Os::Mac, &has(&["brew"])),
    ] {
        let Plan::Run { steps, .. } = p else { panic!() };
        for s in steps {
            let all = format!("{} {}", s.program, s.args.join(" ")).to_lowercase();
            for bad in ["sudo", "password", "passwd", " -s ", "stdin", "echo"] {
                assert!(!all.contains(bad), "{all}");
            }
        }
    }
    // where it cannot honestly be run, the person is told what to do
    assert!(matches!(plan_for(Os::Mac, &has(&[])), Plan::Manual { .. }));
    assert!(matches!(
        plan_for(Os::Windows, &has(&[])),
        Plan::Manual { .. }
    ));
    assert!(matches!(
        plan_for(Os::Linux, &has(&["apt-get"])),
        Plan::Manual { .. }
    ));
    assert!(matches!(
        plan_for(Os::Linux, &has(&["pkexec"])),
        Plan::Manual { .. }
    ));
    assert!(matches!(
        plan_for(Os::Linux, &has(&[])),
        Plan::Manual { .. }
    ));
}

pub(super) fn run_plan() -> Plan {
    Plan::Run {
        name: "Docker",
        steps: vec![Step {
            program: "winget".into(),
            args: vec!["install".into()],
        }],
    }
}

pub(super) async fn settled(f: &Fixture, want: &str) -> Value {
    for _ in 0..200 {
        let v = f.places.list(&f.root).await;
        let c = entry(&v, CONTAINER);
        if c["state"] == want {
            return c;
        }
        tokio::time::sleep(std::time::Duration::from_millis(10)).await;
    }
    panic!(
        "never {want}: {}",
        entry(&f.places.list(&f.root).await, CONTAINER)
    );
}

#[tokio::test]
async fn installing_a_runtime_goes_from_needs_to_installing_to_ready_and_fetches_the_image() {
    let containers = FakeContainers::new(Detected::None);
    let installer = Arc::new(FakeInstaller {
        plan: run_plan(),
        ran: Mutex::default(),
        ends: Ok(()),
        then: Some((containers.clone(), Detected::Ready(docker()))),
    });
    let f = fixture_installing(containers, Some(installer.clone()));
    let c = entry(&f.places.list(&f.root).await, CONTAINER);
    assert_eq!(
        (c["state"].as_str(), c["installs"].as_str()),
        (Some("needs_runtime"), Some("Docker"))
    );
    f.places.install_runtime().await.unwrap();
    settled(&f, "ready").await;
    assert_eq!(installer.ran.lock().unwrap().len(), 1);
    // a runtime that answers is not installed again
    let e = f.places.install_runtime().await.unwrap_err();
    assert!(e.to_string().contains("ready already"), "{e}");
}

#[tokio::test]
async fn an_install_that_stops_says_why_in_one_line_and_can_be_tried_again() {
    let installer = Arc::new(FakeInstaller {
        plan: run_plan(),
        ran: Mutex::default(),
        ends: Err("The password was not given.".into()),
        then: None,
    });
    let f = fixture_installing(FakeContainers::new(Detected::None), Some(installer.clone()));
    f.places.install_runtime().await.unwrap();
    let c = settled(&f, "install_failed").await;
    assert_eq!(c["reason"], "The password was not given.");
    f.places.install_runtime().await.unwrap();
    settled(&f, "install_failed").await;
    assert_eq!(installer.ran.lock().unwrap().len(), 2);
}

#[tokio::test]
async fn where_boopis_cannot_install_it_says_what_to_do_and_checks_again_when_asked() {
    let containers = FakeContainers::new(Detected::None);
    let installer = Arc::new(FakeInstaller {
        plan: Plan::Manual {
            name: "Docker",
            how: "Install Docker Desktop, then check again.".into(),
            page: Some("https://example.test/docker"),
        },
        ran: Mutex::default(),
        ends: Ok(()),
        then: None,
    });
    let f = fixture_installing(containers.clone(), Some(installer.clone()));
    f.places.install_runtime().await.unwrap();
    let c = entry(&f.places.list(&f.root).await, CONTAINER);
    assert_eq!(c["state"], "manual");
    assert_eq!(c["reason"], "Install Docker Desktop, then check again.");
    assert_eq!(c["page"], "https://example.test/docker");
    assert!(installer.ran.lock().unwrap().is_empty(), "nothing is run");
    // the person did it; boopis looks again
    *containers.found.lock().unwrap() = Detected::Ready(docker());
    assert!(matches!(
        f.places.check_runtime(&f.root).await.as_str(),
        "ready" | "downloading"
    ));
    settled(&f, "ready").await;
}

#[tokio::test]
async fn a_runtime_that_is_there_but_not_running_is_stopped_and_named_only_in_the_entry() {
    let f = fixture_with(FakeContainers::new(Detected::Stopped(docker())));
    let v = f.places.list(&f.root).await;
    let c = entry(&v, CONTAINER);
    assert_eq!(
        (c["state"].as_str(), c["runtime"].as_str()),
        (Some("stopped"), Some("Docker"))
    );
    assert_eq!(c["label"], "This computer");
    assert_eq!(Setup::default(), Setup::Idle);
}

#[tokio::test]
async fn the_places_show_this_computer_first_and_working_directly_hidden() {
    let f = fixture_with(FakeContainers::new(Detected::Ready(docker())));
    let v = f.places.list(&f.root).await;
    assert_eq!(v[0]["id"], CONTAINER);
    assert_eq!(
        (v[0]["default"].as_bool(), v[0]["recommended"].as_bool()),
        (Some(true), Some(true))
    );
    let here = entry(&v, HERE);
    assert_eq!(
        (here["hidden"].as_bool(), here["default"].as_bool()),
        (Some(true), Some(false))
    );
    // no runtime: the same two, and the default is working directly
    let f = fixture();
    let v = f.places.list(&f.root).await;
    assert_eq!(entry(&v, HERE)["default"], true);
    assert_eq!(entry(&v, CONTAINER)["state"], "needs_runtime");
    for p in &v {
        for k in ["label", "hint"] {
            assert!(
                p[k].as_str().unwrap().split_whitespace().count() <= 10,
                "{p}"
            );
        }
    }
    // the onboarding offers This computer in whatever state, and never working directly
    let offered = crate::onboarding::offered(&v);
    let ids: Vec<&str> = offered.iter().filter_map(|p| p["id"].as_str()).collect();
    assert_eq!(ids, vec![CONTAINER]);
}

#[tokio::test]
async fn a_bot_s_place_state_names_the_default_and_the_runtime_for_the_details() {
    let f = fixture_with(FakeContainers::new(Detected::Ready(docker())));
    *f.containers.image.lock().unwrap() = true;
    adopt_default(&f.engine, &f.layout, &*f.containers, "kai").await;
    let s = f.places.bot_state(&f.root, "kai").await;
    assert_eq!(
        (s["default"].as_str(), s["runtime"].as_str()),
        (Some(CONTAINER), Some("Docker"))
    );
    assert_eq!(s["bot"]["uses_default"], true);
    // a bot with no entry works on this computer and says so
    let s = f.places.bot_state(&f.root, "lia").await;
    assert_eq!(
        (
            s["bot"]["place"].as_str(),
            s["bot"]["uses_default"].as_bool()
        ),
        (Some(HERE), Some(false))
    );
}

#[test]
fn every_key_a_place_writes_is_in_the_list_the_engine_settings_test_holds() {
    for k in ["terminal.docker_image", "terminal.docker_volumes"] {
        assert!(KEYS.contains(&k), "{k}");
    }
}
