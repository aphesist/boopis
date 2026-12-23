use serde::Serialize;
use specta::Type;

use crate::commands::RendererState;
use crate::renderer::RendererReport;

const MOTION_VAR: &str = "BOOPIS_MOTION";
const CPU_SWITCHES: [&str; 2] = [
    "WEBKIT_DISABLE_DMABUF_RENDERER",
    "WEBKIT_DISABLE_COMPOSITING_MODE",
];
const SOFTWARE_GL: &str = "LIBGL_ALWAYS_SOFTWARE";
const GL_DRIVERS: [&str; 6] = ["nvidia", "nouveau", "i915", "xe", "amdgpu", "radeon"];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum Paint {
    Gpu,
    Cpu,
    Unknown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum Moves {
    Full,
    Dip,
    None,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
pub struct MotionFacts {
    pub paint: Paint,
    pub asked: Option<Moves>,
}

fn asked(raw: Option<&str>) -> Option<Moves> {
    match raw?.trim().to_ascii_lowercase().as_str() {
        "full" => Some(Moves::Full),
        "dip" => Some(Moves::Dip),
        "none" => Some(Moves::None),
        _ => None,
    }
}

fn paint(report: &RendererReport, webkitgtk: bool) -> Paint {
    if !webkitgtk {
        return Paint::Gpu;
    }
    let on = |name: &str| {
        report
            .environment
            .iter()
            .any(|(k, v)| k == name && v != "0")
    };
    if CPU_SWITCHES.iter().any(|k| on(k)) || on(SOFTWARE_GL) {
        return Paint::Cpu;
    }
    let drawn = report
        .gpus
        .iter()
        .filter_map(|g| g.driver.as_deref())
        .any(|d| GL_DRIVERS.contains(&d));
    if drawn { Paint::Gpu } else { Paint::Unknown }
}

#[tauri::command]
#[specta::specta]
#[allow(clippy::needless_pass_by_value)]
pub fn motion_facts(state: tauri::State<'_, RendererState>) -> MotionFacts {
    MotionFacts {
        paint: paint(&state.0, cfg!(target_os = "linux")),
        asked: asked(std::env::var(MOTION_VAR).ok().as_deref()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::renderer::Gpu;

    fn report(env: &[(&str, &str)], drivers: &[Option<&str>]) -> RendererReport {
        let mut r = crate::startup(false).report;
        r.environment = env
            .iter()
            .map(|(k, v)| ((*k).to_owned(), (*v).to_owned()))
            .collect();
        r.gpus = drivers
            .iter()
            .map(|d| Gpu {
                card: "card0".into(),
                vendor: "0x8086".into(),
                driver: d.map(Into::into),
                boot_display: true,
            })
            .collect();
        r
    }

    #[test]
    fn a_switch_that_leaves_the_gpu_out_means_the_cpu_paints() {
        for k in CPU_SWITCHES.iter().chain([&SOFTWARE_GL]) {
            assert_eq!(
                paint(&report(&[(k, "1")], &[Some("i915")]), true),
                Paint::Cpu
            );
            assert_eq!(
                paint(&report(&[(k, "0")], &[Some("i915")]), true),
                Paint::Gpu
            );
        }
    }

    #[test]
    fn a_known_driver_means_the_gpu_paints_and_the_shared_memory_switch_keeps_it() {
        let shm = [("WEBKIT_DMABUF_RENDERER_FORCE_SHM", "1")];
        assert_eq!(paint(&report(&shm, &[Some("nvidia")]), true), Paint::Gpu);
        assert_eq!(paint(&report(&[], &[Some("amdgpu")]), true), Paint::Gpu);
    }

    #[test]
    fn no_gpu_or_one_this_does_not_know_is_unknown() {
        for drivers in [&[][..], &[None][..], &[Some("bochs-drm")][..]] {
            assert_eq!(paint(&report(&[], drivers), true), Paint::Unknown);
        }
    }

    #[test]
    fn a_web_view_that_is_not_webkitgtk_paints_on_the_gpu() {
        assert_eq!(paint(&report(&[], &[]), false), Paint::Gpu);
    }

    #[test]
    fn only_the_three_forms_can_be_asked_for() {
        assert_eq!(asked(Some(" Full ")), Some(Moves::Full));
        assert_eq!(asked(Some("dip")), Some(Moves::Dip));
        assert_eq!(asked(Some("none")), Some(Moves::None));
        assert_eq!(asked(Some("fast")), None);
        assert_eq!(asked(None), None);
    }
}
