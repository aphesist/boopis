//! What a project folder may never be, what a failed write leaves, and who opts in to containers.

use super::project::{colon_free, plain};
use super::runtime::{entry, run_plan, settled};
use super::*;

struct Machine {
    _tmp: tempfile::TempDir,
    data: PathBuf,
    root: PathBuf,
    home: PathBuf,
}

/// The private layout: `<data>/engine`, `<data>/secrets`, `<data>/store`, and the person's own home beside it.
fn machine() -> Machine {
    let tmp = tempfile::tempdir().unwrap();
    let base = std::fs::canonicalize(tmp.path()).unwrap();
    let (data, home) = (base.join("data"), base.join("me"));
    let root = data.join("engine");
    for d in [
        root.join("profiles"),
        data.join("secrets"),
        data.join("store"),
        home.join("work"),
        home.join(".ssh"),
        home.join(".config").join("x"),
        home.join(".kube"),
        home.join(".docker"),
    ] {
        std::fs::create_dir_all(d).unwrap();
    }
    std::fs::write(data.join("secrets").join("secrets.json"), "{}").unwrap();
    Machine {
        _tmp: tmp,
        data,
        root,
        home,
    }
}

fn check(m: &Machine, p: &Path) -> Result<String> {
    check_project(
        &p.to_string_lossy(),
        &[m.root.as_path(), m.data.as_path()],
        Some(&m.home),
    )
}

#[test]
fn nothing_of_boopis_s_own_data_folder_is_ever_a_project() {
    let m = machine();
    assert!(check(&m, &m.home.join("work")).is_ok());
    for no in [
        m.data.clone(),
        m.root.clone(),
        m.root.join("profiles"),
        m.data.join("secrets"),
        m.data.join("store"),
        m.data.join("secrets").join("secrets.json"),
    ] {
        assert!(check(&m, &no).is_err(), "{}", no.display());
    }
    // what holds the data folder is refused too
    assert!(check(&m, m.data.parent().unwrap()).is_err());
}

#[test]
fn a_folder_written_from_the_home_is_given_whole_and_guarded_the_same() {
    let m = machine();
    let want = m.home.join("work").to_string_lossy().into_owned();
    assert_eq!(check(&m, Path::new("~/work")).unwrap(), want);
    for no in ["~", "~/.ssh", "~/missing", "~someone/work"] {
        assert!(check(&m, Path::new(no)).is_err(), "{no}");
    }
}

#[test]
fn the_home_what_holds_it_logins_and_the_runtime_s_socket_are_refused() {
    let m = machine();
    for no in [
        m.home.clone(),
        m.home.parent().unwrap().to_path_buf(),
        PathBuf::from("/"),
        m.home.join(".ssh"),
        m.home.join(".config"),
        m.home.join(".config").join("x"),
        m.home.join(".kube"),
        m.home.join(".docker"),
        m.home.join("missing"),
    ] {
        assert!(check(&m, &no).is_err(), "{}", no.display());
    }
    for run in ["/run", "/var/run"] {
        if Path::new(run).is_dir() {
            assert!(check(&m, Path::new(run)).is_err(), "{run}");
        }
    }
    // a colon is the separator of `host:container`
    for bad in ["/tmp/a:b", "", "/tmp/\nx"] {
        assert!(check_project(bad, &[], Some(&m.home)).is_err(), "{bad:?}");
    }
}

#[cfg(unix)]
#[test]
fn a_link_into_a_refused_folder_is_refused_after_it_is_followed() {
    let m = machine();
    let into_ssh = m.home.join("work").join("looks-fine");
    std::os::unix::fs::symlink(m.home.join(".ssh"), &into_ssh).unwrap();
    let into_secrets = m.home.join("work").join("secrets");
    std::os::unix::fs::symlink(m.data.join("secrets"), &into_secrets).unwrap();
    let fine = m.home.join("work").join("fine");
    std::os::unix::fs::symlink(m.home.join("work"), &fine).unwrap();
    assert!(check(&m, &into_ssh).is_err());
    assert!(check(&m, &into_secrets).is_err());
    assert!(check(&m, &fine).is_ok());
}

#[test]
fn a_windows_verbatim_prefix_is_taken_off_and_the_colon_rule_holds_on_the_result() {
    assert_eq!(plain(r"\\?\C:\Users\me\work"), r"C:\Users\me\work");
    assert_eq!(plain(r"\\?\UNC\server\share"), r"\\?\UNC\server\share");
    assert_eq!(plain("/home/me"), "/home/me");
    assert!(colon_free(r"C:\Users\me"));
    assert!(colon_free("C:/Users/me"));
    assert!(!colon_free(r"C:\Users\a:b"));
    assert!(!colon_free(r"\\?\C:\Users"));
}

#[cfg(windows)]
#[test]
fn a_windows_folder_is_given_to_the_engine_without_the_verbatim_prefix() {
    let m = machine();
    let got = check(&m, &m.home.join("work")).unwrap();
    assert!(!got.starts_with(r"\\"), "{got}");
    assert!(colon_free(&got));
}

#[tokio::test]
async fn a_failed_engine_write_leaves_the_record_as_it_was() {
    let f = fixture_with(FakeContainers::new(Detected::Ready(docker())));
    let project = tempfile::tempdir().unwrap();
    let want = std::fs::canonicalize(project.path())
        .unwrap()
        .to_string_lossy()
        .into_owned();
    assign(&f.engine, &f.layout, "kai", CONTAINER)
        .await
        .unwrap();
    *f.engine.fails.lock().unwrap() = true;
    let data = Path::new("/nowhere");
    f.places
        .set_project(&f.engine, &f.layout, "kai", Some(&want), None, data)
        .await
        .unwrap_err();
    assert_eq!(Record::load(&f.root).bots["kai"].project, None);
    *f.engine.fails.lock().unwrap() = false;
    f.places
        .set_project(&f.engine, &f.layout, "kai", Some(&want), None, data)
        .await
        .unwrap();
    assert_eq!(
        Record::load(&f.root).bots["kai"].project.as_deref(),
        Some(want.as_str())
    );
}

#[tokio::test]
async fn an_old_record_keeps_new_bots_where_they_went_until_the_person_chooses() {
    let f = fixture_with(FakeContainers::new(Detected::Ready(docker())));
    std::fs::create_dir_all(file(&f.root).parent().unwrap()).unwrap();
    std::fs::write(file(&f.root), r#"{"version":1,"servers":[],"bots":{}}"#).unwrap();
    assert_eq!(f.places.effective_default(&f.root).await, HERE);
    adopt_default(&f.engine, &f.layout, &*f.containers, "lia").await;
    assert_eq!(Record::load(&f.root).bots["lia"].place, HERE);
    // choosing "no choice" gives the containers back
    f.places.set_default(&f.root, AUTO).await.unwrap();
    assert_eq!(Record::load(&f.root).default, None);
    assert_eq!(f.places.effective_default(&f.root).await, CONTAINER);
    // a new install has none, and a runtime that answers wins
    let g = fixture_with(FakeContainers::new(Detected::Ready(docker())));
    assert_eq!(g.places.effective_default(&g.root).await, CONTAINER);
}

#[tokio::test]
async fn the_image_is_fetched_at_start_only_for_a_person_who_chose_containers() {
    let f = fixture_with(FakeContainers::new(Detected::Ready(docker())));
    f.places.settle(&f.root).await;
    let c = entry(&f.places.list(&f.root).await, CONTAINER);
    assert_eq!(c["state"], "download", "nothing is fetched for no one");
    // a bot that works in a container
    assign(&f.engine, &f.layout, "kai", CONTAINER)
        .await
        .unwrap();
    f.places.settle(&f.root).await;
    let c = entry(&f.places.list(&f.root).await, CONTAINER);
    assert!(
        matches!(c["state"].as_str(), Some("downloading" | "ready")),
        "{c}"
    );
    // the default chosen
    let g = fixture_with(FakeContainers::new(Detected::Ready(docker())));
    g.places.set_default(&g.root, CONTAINER).await.unwrap();
    let c = entry(&g.places.list(&g.root).await, CONTAINER);
    assert!(
        matches!(c["state"].as_str(), Some("downloading" | "ready")),
        "{c}"
    );
}

#[tokio::test]
async fn turning_without_containers_off_clears_the_choice_with_no_runtime_too() {
    let f = fixture();
    Record::update(&f.root, |r| {
        r.default = Some(HERE.to_owned());
        Ok(())
    })
    .unwrap();
    f.places.set_default(&f.root, AUTO).await.unwrap();
    assert_eq!(Record::load(&f.root).default, None);
    // the container itself is still refused while none answers
    assert!(f.places.set_default(&f.root, CONTAINER).await.is_err());
}

#[tokio::test]
async fn a_stopped_runtime_is_not_installed_over_and_a_panicking_install_does_not_wedge() {
    let f = fixture_with(FakeContainers::new(Detected::Stopped(docker())));
    let e = f.places.install_runtime().await.unwrap_err();
    assert!(e.to_string().contains("Start your containers"), "{e}");
    let installer = Arc::new(FakeInstaller {
        plan: run_plan(),
        ran: Mutex::default(),
        ends: Err("panic".into()),
        then: None,
    });
    let f = fixture_installing(FakeContainers::new(Detected::None), Some(installer));
    f.places.install_runtime().await.unwrap();
    settled(&f, "install_failed").await;
    // and tried again
    f.places.install_runtime().await.unwrap();
    settled(&f, "install_failed").await;
}

#[tokio::test]
async fn a_failure_left_over_goes_when_a_runtime_answers() {
    let containers = FakeContainers::new(Detected::None);
    let installer = Arc::new(FakeInstaller {
        plan: run_plan(),
        ran: Mutex::default(),
        ends: Err("The install stopped before it finished.".into()),
        then: None,
    });
    let f = fixture_installing(containers.clone(), Some(installer));
    f.places.install_runtime().await.unwrap();
    settled(&f, "install_failed").await;
    *containers.found.lock().unwrap() = Detected::Ready(docker());
    let c = entry(&f.places.list(&f.root).await, CONTAINER);
    assert_ne!(c["state"], "install_failed", "{c}");
}
