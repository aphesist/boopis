use crate::error::Result;

#[cfg(not(feature = "dev-fixtures"))]
#[derive(Debug, Default, Clone, Copy)]
pub struct Faults;

#[cfg(not(feature = "dev-fixtures"))]
impl Faults {
    #[must_use]
    pub fn none() -> Self {
        Self
    }

    #[allow(clippy::unused_self)]
    pub fn tick(&self) -> Result<()> {
        Ok(())
    }

    #[allow(clippy::unused_self)]
    pub fn restore_tick(&self) -> Result<()> {
        Ok(())
    }
}

#[cfg(feature = "dev-fixtures")]
type Interference = Box<dyn Fn() + Send + Sync>;

#[cfg(feature = "dev-fixtures")]
#[derive(Default)]
pub struct Faults {
    fail_at: Option<usize>,
    crash_at: Option<usize>,
    fail_restore_at: Option<usize>,
    interfere_at: Option<(usize, Interference)>,
    ticks: std::sync::atomic::AtomicUsize,
    restore_ticks: std::sync::atomic::AtomicUsize,
}

#[cfg(feature = "dev-fixtures")]
impl std::fmt::Debug for Faults {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Faults")
            .field("fail_at", &self.fail_at)
            .field("crash_at", &self.crash_at)
            .field("fail_restore_at", &self.fail_restore_at)
            .field("interfere_at", &self.interfere_at.as_ref().map(|(k, _)| k))
            .finish_non_exhaustive()
    }
}

#[cfg(feature = "dev-fixtures")]
impl Faults {
    #[must_use]
    pub fn none() -> Self {
        Self::default()
    }

    #[must_use]
    pub fn fail_at(k: usize) -> Self {
        Self {
            fail_at: Some(k),
            ..Self::default()
        }
    }

    #[must_use]
    pub fn crash_at(k: usize) -> Self {
        Self {
            crash_at: Some(k),
            ..Self::default()
        }
    }

    #[must_use]
    pub fn fail_restore_at(mut self, k: usize) -> Self {
        self.fail_restore_at = Some(k);
        self
    }

    #[must_use]
    pub fn and_fail_at(mut self, k: usize) -> Self {
        self.fail_at = Some(k);
        self
    }

    #[must_use]
    pub fn interfere_at(mut self, k: usize, act: impl Fn() + Send + Sync + 'static) -> Self {
        self.interfere_at = Some((k, Box::new(act)));
        self
    }

    #[must_use]
    pub fn steps(&self) -> usize {
        self.ticks.load(std::sync::atomic::Ordering::SeqCst)
    }

    pub fn tick(&self) -> Result<()> {
        let n = self.ticks.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        if let Some((k, act)) = &self.interfere_at
            && *k == n
        {
            act();
        }
        if self.crash_at == Some(n) {
            return Err(crate::error::Error::InjectedCrash);
        }
        if self.fail_at == Some(n) {
            return Err(crate::error::Error::io(
                "injected failure",
                std::io::Error::other(format!("step {n}")),
            ));
        }
        Ok(())
    }

    pub fn restore_tick(&self) -> Result<()> {
        let n = self
            .restore_ticks
            .fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        if self.fail_restore_at == Some(n) {
            return Err(crate::error::Error::io(
                "injected restore failure",
                std::io::Error::other(format!("step {n}")),
            ));
        }
        Ok(())
    }
}
