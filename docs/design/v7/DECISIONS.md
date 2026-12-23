# The owner's UI decisions

**The owner has not read this list yet.** An agent compressed it on 23 December 2026 from longer notes. Where a row looks wrong, his exact
words decide: those from 4 December are in `docs/refactor/OWNER.md`, the earlier ones in git history
(`git show b5307e9d:docs/design/v7/REPASS.md` and `git show b5307e9d:apps/desktop/AGENTS.md`). Comments and documents that say "REPASS" mean
that file.

One row per decision that a builder cannot see in the code or on a board. Words in quotes are his. A later row wins over an earlier
one, and both win over a board. Decisions about bots' computers, sign-ins, models and rules are ADRs in `docs/DECISIONS.md`. When he decides something, add the row the same
day, with his words, and move the row it replaces to "Replaced".

The written v7 spec is not on this branch, on purpose: a build made from it was rejected. It is
`docs/design/v7/DESIGN-SYSTEM.md` on `origin/w31/design-system-v7`. The boards and this list outrank it.

`(lead)` marks a choice a lead made with his leave ("you're on fable so make design decisions on your own", 25 November). It holds until he
says otherwise, and it is not his approval.

## Everywhere

| Decision | When |
|---|---|
| The app looks like the approved boards, and components really work: "it'd be unintelligent to go about this as a screen mirroring and not actually making the components themselves, like the sidebar, functional" | 25 Nov |
| Everything moves smoothly: "no jumps, no cuts, everything transitions". Three standard springs, chosen in Settings; "let's use smooth as the standard one" | 4 Dec |
| A chosen item: a neutral ring that follows the item's contour for bot looks; a grey tile that slides everywhere else. Never an accent ring copied per picker | 4 Dec |
| Cut edges of a scroller look the same at top and bottom: a light blur where the engine draws one, a plain strip elsewhere | 4 Dec |
| A wait or a download shows real progress and the bot working: "right now nothing really happens" | 4 Dec |
| Hold to approve takes 1 second, everywhere | v6, still holds |
| The accent is Iris and there is no accent setting | 3 Dec |
| Keyboard first: every action has a key, and the one keymap feeds the shortcut sheet, Settings and the palette | v6, still holds |
| A card animates its height when its state changes, the one height animation; under reduced motion it snaps. (Questioned in the audit of 23 December) | v6, still holds |
| A form is one card family: one renderer from the schema, the asker named on every card, answered in one place. A secret leaves its field only for the key store | v6, still holds |
| A long name is cut with an ellipsis and shown whole in its tooltip; the accessible name is always whole | v6, still holds |
| Copy is short everywhere: "how many times do i need to say i don't want this verboseness in the app? nowhere." | 27, 29 Nov |
| A model name has its provider's logo beside it, in one colour; brand colours are for the model menu, setup and sign-in. An unknown family gets the neutral mark | Nov, ADR-0040 |
| Real logos in colour for services and labs ("Real logos, obviously. They should be coloured too."); board 15's letters only where no mark is known | 27 Nov |
| The word for refusing is "Deny", also where a board says "Decline" (lead) | 25 Nov |
| The interface size is the web view's zoom (100, 112, 125%), never a second set of sizes | 22 Nov |
| A control whose feature does not exist is not shown | 25 Nov |
| Settings and other dialogs are centred, against boards 14 and 15; Appearance keeps the scrim and does not step aside | 29 Nov |
| Every layer that covers the whole window carries the window's controls (first run once had no way to close on Windows) | 22 Nov |
| The logo is boopis's mark in one colour. It is never a model's mark, the app icon or φ | v6, still holds |

## Bots and orbs

| Decision | When |
|---|---|
| A bot has one look everywhere, its saved one: "the bots are showing up different in the chat then what they are actually supposed to be" | 22 Nov |
| Eyes belong to the state, never to the look. No screen offers eyes | 19 Nov |
| No visible orb is redrawn; it changes in place | standing (OWNER.md) |
| At rest an orb keeps today's gentle drift, at the fixed angle. The fixed angle is how any idle or still bot is drawn | 4 Dec |
| A bot at work shows it: "make the bot 'work', spin, change its eyes to those grid like eyes … everything should be more visual so the user can actually see if something is indeed happening" | 4 Dec |
| Reduced motion reduces an orb's movement and never freezes it | v6, still holds |
| Every profile but the default is a bot; one boopis did not make says "outside" quietly, until boopis saves a setting for it | 19 Nov |
| Archived bots fold at the foot of the Bots list. A name in use again refuses the restore in words | 19 Nov |
| New bot opens a popup with name, shape and colour first: "i can't name it, i can't choose its shape, color, nothing". Shapes are drawn as the bots. No description field: "make it create its description automatically" | 4 Dec |
| A bot left before its first answer stays (lead) | 4 Dec |
| The boopis bot cannot be archived or deleted (lead) | REPASS, QA batch B |

## Sidebar and rail

| Decision | When |
|---|---|
| The open sidebar is board K02's, on both tabs: the Sessions / Bots switch on top, the boopis bot at 44, rows of 28 | 23, 25 Nov |
| The collapsed rail carries the switch upright. On Sessions it shows no bots | 25 Nov |
| A group's members overlap, one step everywhere: "actually looks cool, we'd just need to make it more consistent". In the rail they sit in a circle, because groups were "indistinguishible from bots themselves" | 22, 23 Nov |
| The rail's "+N" is a small filled chip to the right, clear of the bots, about half a bot tall | 25 Nov |

## Composer

| Decision | When |
|---|---|
| The mic is transcription and nothing else: "it reads your voice and transcribes it into text." It never mentions a voice model | 26 Nov |
| The voice circle always shows ("it's not supposed to be hidden, it just will not come out functioning from the get go") and says what it needs. Talking to bots is 0.3.0 | 26, 28 Nov |
| Stop is a button of its own at the start of the right cluster: [stop] [mic] [primary]. The primary never becomes Stop, and nothing shifts. It is not red (lead's drawing) | 25 Nov |
| "@" suggests whom the message can name, and the pick is one capsule in the text, the same as in the sent message: "the @ designs are not appearing … it stays as a text" | 23, 25 Nov |
| A session's "@" lists files and bots, "/" the commands, "$" the skills (lead) | REPASS, QA batch A |
| "@all" is named in the attention amber, not the text colour | 25 Nov |
| Attachments are chips with the bare file name | 25 Nov |
| Keys: ctrl+Enter steers with the queued message in a running session, Enter queues (his pick S06); the rest waits for a keys pass | 23, 25 Nov |
| Picking a model by hand turns Smart off, picking Automatic turns it on, Esc changes nothing. Smart never picks a heavy model | Nov; ADR-0032, ADR-0037 |

## Conversations and rooms

| Decision | When |
|---|---|
| A started session is boards S20 to S23, not 10 and 13 | 25 Nov |
| A project with no trusted gate falls back to Supervised and says so; a step is never swapped silently (his pick S02 B) | 23 Nov |
| Switching sessions never stops a running turn | 23 Nov |
| A message written while a room works is held until the discussion ends, because the engine would drop the working member's answer. It can be taken back or sent now | 22 Nov |
| A member's message addressed to the person stands out: "it needs to be more visible and actually mean something". Only a member's words count, never the person's own | 23 Nov |
| Left out: the huddle fold, the "to nina" line, the presence tool words | 25 Nov |
| Bots ask only through approvals | 23 Nov |
| Switching bots looks as it does now, without jumps or cuts | 4 Dec |
| A disclosure slides open | 4 Dec |

## Dock

| Decision | When |
|---|---|
| Pitch black in every theme; no setting for it | v6, still holds |
| One shape, orbs on its centre axis: "it feels bad, looks bad, and is badly drawn" was the version before | 29 Nov |
| It is on the Sessions tab only, and hidden until the person has a bot of their own | 19 Nov (R-dock-2); v7 spec 21.4 |
| Nothing depends on the dock: what it shows can be reached elsewhere | v6, still holds |
| One click opens a bot's card, the same orb or Esc closes it, a double click or mod+Enter opens the full chat. A click outside closes it | v6, still holds |
| "put an option that centralizes the dock and makes sure it doesn't move with the other bars/animations" (off by default) | 22 Nov |
| Order: needs you, working, the rest, against board K05's still (lead) | 26 Nov |

## First run and settings

| Decision | When |
|---|---|
| No screen asks about the engine settings boopis needs: "this screen doesn't need to exist" | 29 Nov |
| The onboarding never asks for a folder | 15 Dec |
| Answers stay in the chat from step to step; Try it reads with the person's real model | 15 Dec |
| Approvals in Settings holds the rules for every bot; a bot's own rules are in its sheet. No default cap and no default rules | 27 Nov |
| The three kinds of computer are equal choices, with Later | 11 Dec |

## Mods

| Decision | When |
|---|---|
| A mod draws only in the approved places, in the theme's tokens, and carries its glyph and name wherever it speaks | 19 Nov |
| A mod's colour that would make text hard to read is skipped, and the card says so | 19 Nov |

## Replaced (do not build)

| Was | Now |
|---|---|
| Dock pages with dots, the minimised pill, the expanded roster | one card or the asks (v7 21.4, 29 Nov) |
| The composer rising 22 px for a mod's status | the status is an item on the composer's line (28 Nov) |
| "Smart" hides the model chip; its menu entry was "Smart" | the line always says who answers; the entry is "Automatic (Smart)" |
| An accent per preset (Graphite, Typewriter), five accents to choose | Iris only |
| New bot as a form with tabs; then as a chat with no form | the popup |
| The mic showing "Set up voice" | withdrawn 26 Nov |
| "The collapsed rail has no tab button yet" | it has the upright switch |
| Letters on Store and Connectors tiles | real logos |
| Settings 64 px from the top | centred |
