# Question renders

Clips for the owner's open questions. `record.js` makes them all: `node docs/refactor/questions/record.js` from the repo root
(needs the UI's installed deps and ffmpeg). Every frame comes from a fixed clock: each Web Animation is set to a time, one frame
every 1/60 s, then screenshotted at 2x. Nothing is a screen capture.

## Q-3: how the Sessions/Bots thumb moves (L-motion-3)

The control is the real v7 Segmented (its CSS and the v7 tokens, dark, loaded by path in `q3-thumb.html`) on the sidebar's ground.
One thing is new: the chosen item's fill is a thumb that moves by `transform` only. Each clip moves it four times (two round trips).

The options A-C are Apple's spring presets as given in WWDC23 "Animate with springs"
(https://developer.apple.com/videos/play/wwdc2023/10158/). Each preset also takes an `extraBounce` on top; these clips use 0.
Stiffness and damping come from Apple's duration and bounce (mass 1, stiffness (2π/duration)², damping 4π(1−bounce)/duration).
Apple's duration is a "perceptual" duration; the settle time (within 1% of the target) is listed apart. The app would ship each as
a CSS `linear()` curve sampled from the spring, with the duration below; both are in `q3-springs.json`.

| File | What it shows | Duration, bounce | Overshoot | Settles (1%) | `linear()` length |
|---|---|---|---|---|---|
| `q3-today.mp4` / `.gif` | today's `--spring`, for comparison | cubic-bezier(.22,1,.36,1), 300 ms | 0% | 195 ms | 300 ms |
| `q3-A.mp4` / `.gif` | A, Apple .smooth | 0.5 s, bounce 0 | 0% | 528 ms | 592 ms |
| `q3-B.mp4` / `.gif` | B, Apple .snappy | 0.5 s, bounce 0.15 | 0.6% | 355 ms | 539 ms |
| `q3-C.mp4` / `.gif` | C, Apple .bouncy | 0.5 s, bounce 0.3 | 4.6% | 523 ms | 557 ms |
| `q3-D.mp4` / `.gif` | D, the fit to MOTION-SPEC 2.1 (the details panel) | 0.27 s, bounce 0 | 0% | 285 ms | 320 ms |
| `q3-all.mp4` / `.gif` | all five stacked, today on top, moving together | | | | |
| `q3-springs.json` | each option's numbers, ready to become tokens | | | | |
| `q3-thumb.html` | the page the clips are drawn from | | | | |

- D is a critically damped spring fitted to MOTION-SPEC 2.1's samples (RMS .001 open, .015 close). It is the only one inside what
  the spec measured; B and C go beyond it, per the owner's "a little bouncy". A is slower than the spec measured.
- The `linear()` curve runs until the spring is within 0.5% of the target, then lands on it, so the curve is longer than the settle.
- The GIFs run at 50 fps (a GIF cannot hold 60). The stacked GIF is at half size to stay under 1 MB.

What the render page adds to the kit's look, and why:

- The items keep their word widths, so a single box cannot move by `translateX` alone. The thumb is two round caps and a middle,
  each moved by transform. They are drawn opaque inside a group whose opacity is `--seg-on`'s alpha, so their overlaps show no seam.
- The chosen item draws no fill of its own (the thumb is the fill). The words still change colour with today's transition
  (`--dur-out`, `--ease-out`).
