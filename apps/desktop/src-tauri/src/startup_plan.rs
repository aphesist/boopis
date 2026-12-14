//! What the host decides about the webview before anything starts: the renderer and the GPU (ADR-0024, ADR-0025).

use crate::{gpu, renderer};

/// The renderer's and the GPU's decisions, and what the diagnostics show.
pub struct Startup {
    /// The renderer's inputs.
    pub renderer_inputs: renderer::Inputs,
    /// The GPU's inputs.
    pub gpu_inputs: gpu::Inputs,
    /// Where the GPU choice came from.
    pub gpu_source: gpu::PolicySource,
    /// The GPU decision.
    pub gpu_decision: gpu::Decision,
    /// Everything the diagnostics show.
    pub report: renderer::RendererReport,
}

/// Probe the machine, decide the GPU, then the renderer. `apply` sets the decided variables in the environment, before any
/// thread exists (`run()`); without it nothing changes (`boopis doctor`).
#[must_use]
pub fn startup(apply: bool) -> Startup {
    let mut renderer_inputs = renderer::probe();
    // The GPU first (BOOPIS_GPU): offload moves the rendering, which the renderer rules then judge.
    let (gpu_inputs, gpu_source) = gpu::probe(
        renderer_inputs.gpus.clone(),
        renderer_inputs.session,
        renderer_inputs.webkit.clone(),
    );
    let (gpu_inputs, gpu_decision) = gpu::plan(gpu_inputs);
    #[cfg(target_os = "linux")]
    if apply {
        gpu::apply(&gpu_decision);
    }
    renderer_inputs.offload = gpu_decision.renders_on_nvidia;
    let renderer_decision = renderer::decide(&renderer_inputs);
    #[cfg(target_os = "linux")]
    if apply {
        renderer::apply(&renderer_decision);
    }
    let report = renderer::report(
        &renderer_inputs,
        &renderer_decision,
        gpu::report(&gpu_inputs, gpu_source, &gpu_decision, gpu_inputs.power),
    );
    #[cfg(not(target_os = "linux"))]
    let _ = apply;
    Startup {
        renderer_inputs,
        gpu_inputs,
        gpu_source,
        gpu_decision,
        report,
    }
}
