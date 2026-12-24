# The owner's directives for the light pass

Verbatim, with dates. They rank first among this pass's sources (PLAN.md section 3). Add new ones on the day they are given.

## 4 December 2026

- "the UI animations themselves are really slow/not smooth at all sometimes. here's an example. the title thing there just jumps, the fps looks really low, there's no smoothness here. we need a "smooth animation pass" to all the animations in the entire app."
- "look at how bad this scrolling animation is. also, the little fade at the bottom there looks clean but for some reason there's no fade at the top."
- "the app needs to feel light, smooth, and performatic. right now it feels heavy and stuttery. we need to define a specific model/quality assurance flow and apply it to the entire app."
- "these problems we are hitting here ... shouldn't happen at all. why would you redraw the entire page for every scroll tick? we need more consistency in this project."
- "divise a plan for a full codebase pass/refactor for all the animations, code, performance, rendering, etc that we have. that refactor should have a base and a clear goal stipulated."
- "we already have most of the screens, there's a few left (the bot's computer, feedforward added, the entire app actually functioning) so we can keep that going at the same time"
- "what i want in the end: a succint, readable codebase, that's organized, has no redundancy (the least ammount of redundancy needed, so no useless code. you can delete code if it doesn't need to be there), with clear standardization between files and code and structure and organization. and then the full app with every feature built, no lag, good performance, and all the options."
- "we have both the ui-kit, most of the screens on our sheets, multiple animations i recorded and sent you, our plans and the app itself. so divise a plan that takes all of our own material in consideration and doesn't let a model decide on his own what to actually do."
- On bots at work: "go for a more grokbotty route. we have a bunch of animations, they're there for a reson. make the bot 'work', spin, change its eyes to those grid like eyes (working state), etc. grok also has an animation where the bot itself turns into 3 dots who animate like a 'working' animation ... everything should be more visual so the user can actually see if something is indeed happening or not."
- On the boopis row in the Bots sidebar: "this menu here is clearly misaligned too."

- On the plan: "plan approved, go ahead with phase 1 when ready"

## 4 December 2026, answers to QUESTIONS.md (relayed by the lead)

- Q-1 (Settings fade): "same as how it looks at the bottom, but flipped at the top. that looked good. you could then apply that same blur effect throughout the entire app (right now there's a really ugly opacity effect on the session/chats themselves, at the top and bottom, i think something that actually blurs the content a little and works more like how ios does it with the liquid glass design system looks better. make sure you divise a way to apply the same visual configuration to the entire app, whenever it'd be necessary, like in the settings and in chats, be it session or bot)"
- Q-2 (orbs at rest): "yes, the way they do now. with our fixed angle." Asked which reading: "keep the a" (keep today's ambient drift at the fixed angle).
- Q-3 (tab thumb): "can be smooth and a little bouncy. give me a few options. make whatever movements i decide the standard for the rest of the app/standard for our design system itself"
- Q-4 (bot switch): "just like it looks now, with those visual problems fixed (no jumps, no cuts, everything transitions, etc)."

- Q-5 (disclosure reveal), relayed by the lead: "slides open, everything should feel smooth."
- Direction: "here are two video examples from instagram reels, but base yourself on how modern interfaces feel. especially apple's. use those rules throughout the app" (two reels of motion and styling rules; their captions as the lead paraphrased them are in LEDGER.md rows L-motion-4 to L-motion-10 and QUESTIONS.md Q-8, Q-9)

- New bot popup, shape grid and the selection ring, relayed by the lead (4 Dec): "make the shapes the bots themselves, not just a shape. like how grokbot does it. also that circle thing that appears when something is selected (the focus circle) should be redone to something more modular and that actually works most of the ime (for example, here it doesn't really work, a simple clearer gray bg behind the icon would work better i think, or making the shape itself "bigger" because it's selected while changing nothing else visually). my point is, there's clearly a better, cleaner way to do most of these "selected" states than simply copy and pasting the same accent circle over what is selected." Split by the lead: shapes as bots go to the feature track (bots lock); the selected-state standard is the light pass's (Q-10, L-code-17).
- Shape grid and updates, with two third-party reference recordings (not committed), relayed by the lead (4 Dec): "the shapes there shouldn't be live either way (just the bot itself). grokbot just has the bot miniature icon there with the fixed angle. here we can also see that that circle isn't the accent's color and follows the lines between the actual shape selected. it's cleaner and more modern. there's also a quick example of how an update looks (as you can see, the bot actually moves and i can see what's happening, there's a bar there and all. we should apply this in our onboardings and stuff, when things are downloading. right now nothing really happens)." Split by the lead: the reference ring is Q-10 option D (light pass, L-code-17); downloads and waits show the bot working plus a real progress bar (feature track, onboarding lock, L-onboard-1); a shared progress-bar kit part is the light pass's (L-code-18).

## Answers to the batch (4 Dec, relayed by the lead), verbatim

```
q-10: for the bots specifically, like in the bot creator screen, D. for the rest of the app (like those tabs there, or the settings screen), A, animated.
q-3 - all the apple options are valid. make sure all 3 make the cut and add make it optional in the settings. let's use smooth as the standard one.
q-7 - maintain today
q-8 - didn't quite catch what this is supposed to be. but the second option is the best one (for both the composer thing and the button clicking thing).
q-9 - like the shake, but it's badly animated. could be more like apple's.
the other images (colors and shit) look good. i'd need to see those actually applied in examples to be sure but all the after images look good. not sure i have to decide anything on there.
```

The lead's reading (4 Dec): Q-10 D on bot looks (New bot shapes, swatches, later bot-look pickers), A animated (the tile slides, no scale) everywhere else. Q-3 Smooth, Snappy, Bouncy all ship, chosen in Settings > Appearance, Smooth by default; D dropped. Q-7 keep today. "the second option" = B7 b (fade and shrink, no blur) and A2 b (today's .96 press, 120 ms everywhere). A3 a shake based on Apple's, re-rendered before it ships. B2-B5 provisionally yes, shown on real screens after P2's tokens.

Reading confirmed (4 Dec): "second option there would be "b" in both (fade only, and today with a mouse)"

- Bot shape selector, relayed by the lead (4 Dec): "i'd prefer if the bot shape selector mirrored grokbot's and instead of placing the bots shapes right on, it placed them on our fixed angle (the fixed angle should be the default state of an idle / non-animated bot when it's possible)" The feature track builds it (the picker takes the reference's proportions; every idle or still bot rests at the home angle, K08 B). For the light pass: build L-code-17's contour variant early in P2 so the picker swaps to D first.

- Scroll edges (L-scroll-7), relayed by the lead (4 Dec): "1 - dont know. 2 - can be B. as for the options, i liked C, the masked bands best, but i like the plain strip too. it just needs to be correctly positioned." Lead's reading: (b) a blur where the engine draws backdrop-filter, a strip elsewhere, detected at runtime; the blur is construction C (masked bands); the strip correctly positioned everywhere; the DMABUF question is with the owner (do not assume the GL path).

- Relayed by the lead (4 Dec): Q-9 A3 "shake is good" (ship the damped shake, L-motion-13); scroll edge "lighter C for the edge" (three masked bands, 1, 2, 4 px, wherever a blur draws; strip elsewhere; A and full C removed, L-scroll-10).

## 23 December 2026

- Asked whether to retire `design/v6` (keeping `brand/`) and the test that compares the app with v6 (Q-6): "yes, should retire v6. we have our new design system already, based on grokbot"
- Asked whether a screen or state that no board covers still waits for him, or is built from kit parts after the nearest board, shown to him in batches and treated as undecided until he has seen it: "didnt quite understood this one. again, do your thing." The lead's reading is in PLAN.md section 4.
- Asked whether he confirms banning most code comments as a direction (agents follow them as rules): "sure". The policy and its check are in the root `AGENTS.md` and `scripts/check-comments.mjs`.

## 24 December 2026

- Memory at rest was measured on the packaged app: host plus UI 340 to 419 MB in six states, about 170 MB of it the web view's own libraries; the app's private memory 156 to 243 MB. Asked whether to count private memory against the plan's 250 MB, draw long threads only where they are visible together with the motion work, leave closed Settings and Store pages as they are, and let the boopis mark rest after a few seconds of nothing happening (with Bots open the page used 4 to 6% of a core at rest): "Follow your reccomendation".
- Asked whether the hairline that five floating surfaces have in light and lack in dark comes back, and whether icon buttons stop scaling when pressed inside a container, as the kit's rule says: "Follow your recommendation".
- Asked whether the words of the new states of a worker's question and of the Store's unreadable source stay as built, with two changes (after a quit with a question open, say that boopis was closed; no "What changes" on a row whose lines were not kept): "Keep them and your changes".

## Standing decisions that still hold (from earlier rounds, recorded in COVERAGE and the decisions list)

- No visible orb is ever redrawn; an orb morphs in place.
- The accent is Iris only. Settings dialogs are centred. Look settings live in Appearance.
- A control whose feature does not exist yet is not shown (25 November), except the voice circle (26 November).
- Nothing invented: where no board covers something, it is an owner question (REPASS rule 6).
