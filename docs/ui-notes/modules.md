# Notes: apps/desktop/ui/src/modules

Reasons that no test can hold, one line each. When a line disagrees with the code, trust the code and fix the line.

- `shell/index.ts`: under the first run's page the app does not wait for the dock's orbs, because the wait held that page longer and cost frames; the page covers what is not drawn yet.
- `shell/shell.css`: under reduced motion every element has a 1 ms transition, so a value read right after a change can be read half way; a value that is measured and kept must not transition.
- `dock/dock.css`: the dock is centred by insets and auto margins, not by a -50% translate, because WebKitGTK repainted only the left half of a child that grew inside one.
- `onboarding/onboarding.css`: at the hand-off the views cross-fade evenly, by opacity alone, over one long glide, so a slow frame costs a step of the fade and not a whole view.
- `onboarding/motion.ts`: the faces of the first run are drawn once, unseen and at rest, before the step that needs them, because working them out during that step costs it a frame.
- `store/store.css`, `bots/bots.css`: a padding taken back by an equal negative margin is room for a control's focus ring, which the scroller would cut.
- `session/composer.ts`, `bots/room.ts`, `bots/group-room.ts`: ctrl+Enter sends as Enter does; what it should do instead is not decided.
