# Questions for the owner

A gap (no source says what the person sees or how it moves) or a conflict between two sources at the same level. The lead
sends these to the owner in batches; the work waits.

| id | question | options (each with a lab render or a clip frame) | what the nearest source says | ledger rows waiting | answer (verbatim, dated) |
|---|---|---|---|---|---|
| Q-1 | How tall are the Settings page's edge fades, top and bottom? | a) 28 px, the board-14 bottom fade, used for both edges; b) 16 px (`--scroll-fade`), as every other scroller. Renders: to follow from the lab | board 14 draws a 28 px bottom fade (`dialog.css:36`); the owner asked for a top fade too (4 Dec) | L-scroll-1 | |
| Q-2 | What does an orb do when nothing happens (after some seconds at rest)? | a) keeps breathing as now; b) settles into a still pose and wakes on pointer or state; c) breathes at a lower rate. Clip frames: to follow | G4 asks for no work at rest; the owner's standing rule: an orb is never redrawn, it morphs in place; MOTION-SPEC bot states pending | L-idle-3 | |
| Q-3 | How does the Sessions/Bots selection move between tabs? | a) a thumb slides under the labels; b) a cross-fade of the fills. Only if MOTION-SPEC's "settings tabs" clip does not cover it | `segmented.css:3-6` waits for a measured thumb; no board draws the motion | L-sidebar-3 | |
| Q-4 | What does switching from one bot's chat to another look like? | a) cross-fade of the thread; b) instant, as now. Only if MOTION-SPEC does not cover it | no board or clip found | L-chat-3 | |
| Q-5 | How does content open under a disclosure, tool row or queue fold? | a) height reveal with a fade; b) fade only. Only if MOTION-SPEC does not cover it | chevrons turn in 120 ms (`disclosure.css:6`); no board draws the content's motion | L-chat-4 | |
| Q-6 | Keep `design/v6` (15,534 lines) as the read-only reference the lab's `/v6/` parity tests compare against, or retire it with those tests? | a) keep until P5; b) retire now with the parity tests | PLAN C2 deletes every v6 part a v7 one replaced; AGENTS.md invariant 8 still names the v6 design system | L-code-15 | |
