//! Bots made while the default place could not take them: they work on this computer, say what they wait for, and go there
//! once, when it takes bots.

use std::sync::atomic::{AtomicU32, Ordering};

use super::runtime::entry;
use super::*;
use crate::places::adopt::waiting::move_waiting;

fn choose_container(root: &Path) {
    Record::update(root, |r| {
        r.default = Some(CONTAINER.to_owned());
        Ok(())
    })
    .unwrap();
}

#[tokio::test]
async fn a_bot_made_while_the_image_downloads_waits_and_moves_when_it_is_here() {
    let f = fixture_with(FakeContainers::new(Detected::Ready(docker())));
    choose_container(&f.root);
    assert_eq!(
        adopt_default(&f.engine, &f.layout, &*f.containers, "kai").await,
        None
    );
    let a = Record::load(&f.root).bots["kai"].clone();
    assert_eq!(
        (a.place.as_str(), a.follows_default, a.waiting.as_deref()),
        (HERE, true, Some(CONTAINER))
    );
    // it works directly meanwhile: nothing of the container is in its settings
    let home = f.layout.home("kai").unwrap();
    assert_eq!(f.engine.get(&home, "terminal.backend"), None);
    // the window reads it: on the bot, on the place, and in the onboarding's places
    let view = Record::load(&f.root).bot_view("kai", true);
    assert_eq!(
        (view["place"].as_str(), view["waiting_for"].as_str()),
        (Some(HERE), Some(CONTAINER))
    );
    assert_eq!(view["uses_default"], false);
    let list = f.places.list(&f.root).await;
    assert_eq!(entry(&list, CONTAINER)["waiting"], json!(["kai"]));
    assert_eq!(
        crate::onboarding::offered(&list)[0]["waiting"],
        json!(["kai"])
    );
    assert!(!f.places.takes_bots_now(&f.root, CONTAINER).await);

    // the image is here: the bot goes, and uses the default
    *f.containers.image.lock().unwrap() = true;
    assert!(f.places.takes_bots_now(&f.root, CONTAINER).await);
    let (engine, layout) = (&f.engine, &f.layout);
    let done = move_waiting(&f.root, CONTAINER, |name| async move {
        assign(engine, layout, &name, CONTAINER).await
    })
    .await;
    assert_eq!((done.moved, done.left), (vec!["kai".to_owned()], vec![]));
    let a = Record::load(&f.root).bots["kai"].clone();
    assert_eq!(
        (a.place.as_str(), a.follows_default, a.waiting),
        (CONTAINER, true, None)
    );
    assert_eq!(
        f.engine.get(&home, "terminal.backend"),
        Some(json!("docker"))
    );
    assert_eq!(
        Record::load(&f.root).bot_view("kai", true)["uses_default"],
        true
    );
    assert_eq!(
        entry(&f.places.list(&f.root).await, CONTAINER)["waiting"],
        json!([])
    );
}

#[tokio::test]
async fn a_runtime_that_never_comes_leaves_the_bot_working_directly_and_saying_so() {
    let f = fixture();
    choose_container(&f.root);
    assert_eq!(
        adopt_default(&f.engine, &f.layout, &*f.containers, "kai").await,
        None
    );
    assert!(!f.places.takes_bots_now(&f.root, CONTAINER).await);
    let view = Record::load(&f.root).bot_view("kai", false);
    assert_eq!(
        (view["place"].as_str(), view["waiting_for"].as_str()),
        (Some(HERE), Some(CONTAINER))
    );
    let home = f.layout.home("kai").unwrap();
    assert_eq!(f.engine.get(&home, "terminal.backend"), None);
    // a stopped runtime is no better: the bot keeps working directly, still waiting
    *f.containers.found.lock().unwrap() = Detected::Stopped(docker());
    assert!(!f.places.takes_bots_now(&f.root, CONTAINER).await);
    assert_eq!(
        Record::load(&f.root).bots["kai"].waiting.as_deref(),
        Some(CONTAINER)
    );
}

#[tokio::test]
async fn nothing_moves_twice() {
    let f = fixture_with(FakeContainers::new(Detected::Ready(docker())));
    choose_container(&f.root);
    adopt_default(&f.engine, &f.layout, &*f.containers, "kai").await;
    adopt_default(&f.engine, &f.layout, &*f.containers, "lia").await;
    *f.containers.image.lock().unwrap() = true;
    let puts = AtomicU32::new(0);
    let (engine, layout, puts) = (&f.engine, &f.layout, &puts);
    let put = |name: String| async move {
        puts.fetch_add(1, Ordering::SeqCst);
        tokio::task::yield_now().await;
        assign(engine, layout, &name, CONTAINER).await
    };
    // the place's ready and a bot appearing settle at once
    let (a, b) = tokio::join!(
        move_waiting(&f.root, CONTAINER, put),
        move_waiting(&f.root, CONTAINER, put)
    );
    assert_eq!(puts.load(Ordering::SeqCst), 2, "a bot was moved twice");
    let mut moved: Vec<String> = a.moved.into_iter().chain(b.moved).collect();
    moved.sort();
    assert_eq!(moved, ["kai", "lia"]);
    // and once more later: nothing waits any more
    let again = move_waiting(&f.root, CONTAINER, put).await;
    assert_eq!((again.moved.len(), again.left.len()), (0, 0));
    assert_eq!(puts.load(Ordering::SeqCst), 2);
}

#[tokio::test]
async fn a_bot_that_cannot_move_keeps_working_where_it_did_and_it_is_reported() {
    let f = fixture_with(FakeContainers::new(Detected::Ready(docker())));
    choose_container(&f.root);
    adopt_default(&f.engine, &f.layout, &*f.containers, "kai").await;
    *f.containers.image.lock().unwrap() = true;
    *f.engine.fails.lock().unwrap() = true;
    let (engine, layout) = (&f.engine, &f.layout);
    let done = move_waiting(&f.root, CONTAINER, |name| async move {
        assign(engine, layout, &name, CONTAINER).await
    })
    .await;
    assert_eq!((done.moved, done.left), (vec![], vec!["kai".to_owned()]));
    let a = Record::load(&f.root).bots["kai"].clone();
    assert_eq!(
        (a.place.as_str(), a.waiting.as_deref()),
        (HERE, Some(CONTAINER))
    );
    // the window reads why: on the bot and on the place
    assert_eq!(a.move_failed.as_deref(), Some("hx.engine.unavailable"));
    assert_eq!(
        Record::load(&f.root).bot_view("kai", true)["move_failed"],
        "hx.engine.unavailable"
    );
    assert_eq!(
        entry(&f.places.list(&f.root).await, CONTAINER)["move_failed"],
        json!(["kai"])
    );
    assert!(
        crate::error::recent()
            .iter()
            .any(|e| e.detail.contains("kai could not move to container"))
    );
    // the next time the place is ready it is tried again, and goes
    *f.engine.fails.lock().unwrap() = false;
    let done = move_waiting(&f.root, CONTAINER, |name| async move {
        assign(engine, layout, &name, CONTAINER).await
    })
    .await;
    assert_eq!(done.moved, ["kai"]);
    assert_eq!(
        Record::load(&f.root).bots["kai"].move_failed,
        None,
        "a move that went clears why the last failed"
    );
}

mod looking_again {
    use std::sync::Mutex;
    use std::time::Duration;

    use super::*;
    use crate::places::adopt::look_again::{FIRST, LONGEST, LOOKS, look_again};

    /// A sleep that does not wait and runs `then` after each wait.
    fn sleeps(then: impl Fn(usize) + Send + Sync) -> impl Fn(Duration) -> std::future::Ready<()> {
        let n = Mutex::new(0);
        move |_| {
            let mut n = n.lock().unwrap();
            *n += 1;
            then(*n);
            std::future::ready(())
        }
    }

    #[tokio::test]
    async fn starting_the_runtime_is_enough_the_bots_follow_by_themselves() {
        let f = fixture_with(FakeContainers::new(Detected::Stopped(docker())));
        choose_container(&f.root);
        adopt_default(&f.engine, &f.layout, &*f.containers, "kai").await;
        let containers = f.containers.clone();
        // the person starts Docker before the third look
        let waits = look_again(
            &f.places,
            &f.root,
            &|| true,
            sleeps(move |n| {
                if n == 3 {
                    *containers.found.lock().unwrap() = Detected::Ready(docker());
                }
            }),
        )
        .await;
        assert_eq!(waits, [FIRST, FIRST * 2, FIRST * 4], "the waits double");
        // the look that found it answering started the download (the stand-in finishes it at once)
        for _ in 0..50 {
            if *f.containers.image.lock().unwrap() {
                break;
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        assert!(
            *f.containers.image.lock().unwrap(),
            "the image was not fetched"
        );
        assert!(f.places.takes_bots_now(&f.root, CONTAINER).await);
    }

    #[tokio::test]
    async fn it_stops_when_nobody_waits_or_the_app_goes_and_its_waits_stay_calm() {
        let f = fixture_with(FakeContainers::new(Detected::Stopped(docker())));
        choose_container(&f.root);
        // nobody waits: one look and it is done
        assert_eq!(
            look_again(&f.places, &f.root, &|| true, sleeps(|_| {})).await,
            [FIRST]
        );
        adopt_default(&f.engine, &f.layout, &*f.containers, "kai").await;
        assert_eq!(
            look_again(&f.places, &f.root, &|| false, sleeps(|_| {})).await,
            [FIRST]
        );
        // a runtime that never comes: bounded, never sooner than the first wait, never longer than the longest
        let waits = look_again(&f.places, &f.root, &|| true, sleeps(|_| {})).await;
        assert_eq!(waits.len(), LOOKS as usize);
        assert!(waits.iter().all(|w| *w >= FIRST && *w <= LONGEST));
        assert_eq!(*waits.last().unwrap(), LONGEST);
        assert_eq!(
            Record::load(&f.root).bots["kai"].waiting.as_deref(),
            Some(CONTAINER)
        );
    }
}

mod fresh_into_container {
    use std::sync::atomic::{AtomicU32, Ordering};

    use super::*;

    /// The engine as it answers: `config get` gives its own default for a key the file does not set, `config unset` refuses one.
    #[derive(Default)]
    struct Defaulting {
        set: Mutex<BTreeMap<(PathBuf, String), Value>>,
    }

    use std::sync::Mutex;

    #[async_trait]
    impl Engine for Defaulting {
        async fn config_get(&self, home: &Path, key: &str) -> crate::error::Result<Option<Value>> {
            let set = self
                .set
                .lock()
                .unwrap()
                .get(&(home.to_path_buf(), key.to_owned()))
                .cloned();
            Ok(set.or_else(|| (key == "terminal.docker_volumes").then(|| json!([]))))
        }
        async fn config_set(
            &self,
            home: &Path,
            key: &str,
            value: &str,
        ) -> crate::error::Result<()> {
            self.set
                .lock()
                .unwrap()
                .insert((home.to_path_buf(), key.to_owned()), json!(value));
            let mut tree = json!({});
            for ((h, k), v) in self.set.lock().unwrap().iter() {
                if h == home {
                    let (sec, leaf) = k.split_once('.').unwrap();
                    tree.as_object_mut()
                        .unwrap()
                        .entry(sec)
                        .or_insert(json!({}))[leaf] = v.clone();
                }
            }
            std::fs::write(
                home.join("config.yaml"),
                serde_norway::to_string(&tree).unwrap(),
            )
            .unwrap();
            Ok(())
        }
        async fn config_unset(&self, home: &Path, key: &str) -> crate::error::Result<()> {
            match self
                .set
                .lock()
                .unwrap()
                .remove(&(home.to_path_buf(), key.to_owned()))
            {
                Some(_) => Ok(()),
                None => Err(crate::error::Error::Config(format!(
                    "refused to unset {key}: exit 1: Config key not set: {key}"
                ))),
            }
        }
        async fn enable_plugin(&self, _: &Path, _: &str) -> crate::error::Result<()> {
            Ok(())
        }
        async fn call(&self, _: &Path, _: &str, _: Value) -> crate::error::Result<Value> {
            Ok(json!({}))
        }
        async fn reload_plugins(&self, _: &Path, _: &Path) -> crate::error::Result<()> {
            Ok(())
        }
        async fn restart_when_idle(&self, _: &Path) -> crate::error::Result<bool> {
            Ok(true)
        }
    }

    #[tokio::test]
    async fn a_fresh_bot_with_no_volumes_of_its_own_moves_into_its_container() {
        let f = fixture_with(FakeContainers::new(Detected::Ready(docker())));
        choose_container(&f.root);
        adopt_default(&f.engine, &f.layout, &*f.containers, "kai").await;
        *f.containers.image.lock().unwrap() = true;
        let engine = Defaulting::default();
        let home = f.layout.home("kai").unwrap();
        // the engine answers a default for a key the bot's file does not have
        assert_eq!(
            engine
                .config_get(&home, "terminal.docker_volumes")
                .await
                .unwrap(),
            Some(json!([]))
        );
        let (engine_ref, layout) = (&engine, &f.layout);
        let done = move_waiting(&f.root, CONTAINER, |name| async move {
            assign(engine_ref, layout, &name, CONTAINER).await
        })
        .await;
        assert_eq!((done.moved, done.left), (vec!["kai".to_owned()], vec![]));
        assert_eq!(
            engine.config_get(&home, "terminal.backend").await.unwrap(),
            Some(json!("docker"))
        );
        assert_eq!(Record::load(&f.root).bots["kai"].place, CONTAINER);
    }

    /// Containers whose fetch takes a moment and is counted.
    struct CountingPull {
        pulls: AtomicU32,
    }

    #[async_trait]
    impl Containers for CountingPull {
        async fn runtime(&self) -> Detected {
            Detected::Ready(docker())
        }
        async fn has_image(&self, _: &Runtime, _: &str) -> bool {
            false
        }
        async fn pull(
            &self,
            _: &Runtime,
            _: &str,
            _: &(dyn Fn(u64, Option<u64>) + Send + Sync),
        ) -> std::result::Result<(), String> {
            self.pulls.fetch_add(1, Ordering::SeqCst);
            tokio::time::sleep(std::time::Duration::from_millis(300)).await;
            Ok(())
        }
    }

    #[tokio::test]
    async fn the_image_is_fetched_once_however_many_ask() {
        let containers = Arc::new(CountingPull {
            pulls: AtomicU32::new(0),
        });
        let places = Arc::new(Places::new(
            Arc::new(MemoryStore::default()),
            Arc::new(FakeSsh::new()),
            containers.clone(),
        ));
        let (a, b, c) = tokio::join!(
            places.prepare_container(),
            places.prepare_container(),
            places.prepare_container()
        );
        assert!(a.is_ok() && b.is_ok() && c.is_ok());
        places.prepare_container().await.unwrap();
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
        assert_eq!(containers.pulls.load(Ordering::SeqCst), 1);
    }
}

#[tokio::test]
async fn a_bot_an_apply_did_not_finish_reads_as_unfinished() {
    let f = fixture();
    assert_eq!(
        f.places.bot_state(&f.root, "kai").await["unfinished"],
        false
    );
    crate::team::making::mark(&f.root, "kai").unwrap();
    assert_eq!(f.places.bot_state(&f.root, "kai").await["unfinished"], true);
}
