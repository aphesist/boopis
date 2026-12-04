# Q-9 A3: the wrong-entry shake, damped (L-motion-13)

Owner, 4 Dec: "like the shake, but it's badly animated. could be more like apple's." This re-renders that one clip. Nothing in the app changed. Dark theme, real kit Field, 60 fps.

| File | What it shows |
|---|---|
| `q9-shake.mp4` (44 KB, 1.2 s) | a) the first A3 clip's shake. b) the new damped shake. A Field is marked wrong at 0.5 s. Under each, a trace of the box's real sideways offset (up is left). |
| `q9-shake-slow.mp4` (63 KB, 0.9 s of motion shown over 3.6 s) | The same moment at 1/4 speed, every frame real. |
| `q9-shake-strip.png` (90 KB) | Frames at 0, 31, 62, 94, 125, 187, 250, 375, 500 ms after the entry is marked wrong, both shakes. A dashed line marks where the field rests. |

Colour is the same in both and is not changed: the kit's own Field error state (`field.css`: `.k7-field[data-error] .k7-field__box` sets `inset 0 0 0 var(--hl) var(--red)`, faded by the box's own `transition: box-shadow var(--dur-out) var(--ease-out)`, 120 ms), and the `--red-text` error line. The first A3 clip also added a `--red-soft` fill and a 1.5 px edge; those are left out here so only the motion differs. Both shake the Field's box.

## Source

There is no primary source. Apple does not publish the login window's shake, and none of the searches found a class-dump or Apple sample with its values. The best-cited secondary source is the 2008 Core Animation tutorial that sets out to copy it:

- https://www.cimgf.com/2008/02/27/core-animation-tutorial-window-shake-effect/ ("a variation of this same shaking effect you find in the OS X login window"). Its code builds a `CAKeyframeAnimation` path on the window's x position: for each shake, a line to `NSMinX(frame) - frame.size.width * vigourOfShake`, then to `NSMinX(frame) + frame.size.width * vigourOfShake`; `shakeAnimation.duration = durationOfShake`. The values a reader comment gives for it: `numberOfShakes = 4`, `durationOfShake = .5f`, `vigourOfShake = 0.05f`. The same numbers (4 shakes, 0.5 s) are in an NSWindow category gist, https://gist.github.com/tbmvp/1a79f32b2907565e2003 (as summarised by the page fetch; amplitude scales with the window width).
- That code does not decay: it is a constant-amplitude zig-zag. The decay is not sourced. A CSS recreation (https://gist.github.com/dolbyzerr/4135191, 0.3 s, three swings of 20, 10, 20 px) does not decay either. So the decay below is my choice, to match the owner's "like Apple's" (which dies away); it is the one number to confirm by eye.

The pages were read as data only. Real macOS timing was not measured.

## Exact values

| | Value | From |
|---|---|---|
| Shakes | 4 full cycles (8 swings, 8 Hz) | source |
| Duration | 500 ms, ends at rest | source |
| Amplitude of the first swing | 5% of the shaken box's width: `translateX(5%)`, so 17.6 px on this 352 px Field | source (`vigour` 0.05 of the width) |
| Direction | left first | source (path goes to the left first); same as the first A3 clip |
| Decay | the last swing is 0.1 of the first: k = ln(10) / 0.5 s = 4.605 per s, damping ratio ζ = k / ω = 0.092 | chosen |
| Property | `transform: translateX` only | |

Curve: `x(t) = -A e^(-k t) sin(ω t)`, ω = 2π · 4 / 0.5 s = 50.27 rad/s, scaled so the first swing is exactly 5%. It is one keyframe pair, `from { transform: translateX(0) } to { transform: translateX(5%) }`, with the curve as the easing, so the easing's output is the fraction of 5% (it goes below 0 and ends at 0). 100 stops, one per 5 ms:

```css
@keyframes shake { from { transform: translateX(0); } to { transform: translateX(5%); } }
.k7-field[data-error] .k7-field__box { animation: shake 500ms linear(0, -0.28, -0.529, -0.735, -0.886, -0.975, -1, -0.962, -0.866, -0.721, -0.537, -0.329, -0.109, 0.107, 0.307, 0.479, 0.613, 0.704, 0.747, 0.741, 0.69, 0.599, 0.475, 0.326, 0.165, 0, -0.157, -0.298, -0.413, -0.498, -0.548, -0.562, -0.541, -0.487, -0.405, -0.302, -0.185, -0.062, 0.06, 0.173, 0.269, 0.345, 0.396, 0.42, 0.417, 0.388, 0.337, 0.267, 0.184, 0.093, 0, -0.088, -0.167, -0.232, -0.28, -0.308, -0.316, -0.304, -0.274, -0.228, -0.17, -0.104, -0.035, 0.034, 0.097, 0.151, 0.194, 0.223, 0.236, 0.234, 0.218, 0.189, 0.15, 0.103, 0.052, 0, -0.05, -0.094, -0.131, -0.158, -0.173, -0.178, -0.171, -0.154, -0.128, -0.096, -0.058, -0.019, 0.019, 0.055, 0.085, 0.109, 0.125, 0.133, 0.132, 0.123, 0.107, 0.084, 0.058, 0.029, 0); }
```

`linear()` needs Chromium 113 or later (the app's webview). For older engines the same stops go into WAAPI keyframes unchanged (`translateX(${out * 5}%)`).

The old shake, for reference: `translateX` 0, -8, 8, -6, 6, -3, 3, 0 px at 0, 15, 30, 45, 60, 75, 90, 100% of 360 ms, `ease-in-out` on each step, so the box stops at every turn.

## Rebuild

`src/build-kit.sh <dir>` builds the real kit to a folder outside the repo (needs `pnpm install` in `apps/desktop/ui`), then `KIT_DIR=<dir> TMP_DIR=<scratch> node src/render.mjs` writes the three files here. `node src/curve.mjs` prints the numbers and the `linear()` string. `lib.mjs`, `shell.js`, `shared.css` and `build-kit.sh` are copies of the q7-q9 harness. Chromium and ffmpeg are needed.

## Approximations

- Hover and animation time are stepped by hand (paused, then seeked), so timing is exact, not measured from a live frame rate. At 60 fps a 125 ms period is 7.5 frames, so the clip shows the motion coarsely; the slow clip and the traces show it in full.
- `linear()` is piecewise straight between stops; at 100 stops the largest deviation from the sine is under 1%.
- The strip seeks each cell's animation to its time; the red edge in it is the kit's own fade caught at that moment.
