# The kit's rules

These hold for every component of the v7 kit (`apps/desktop/ui/src/components/v7/`). The words are defined in section 9;
where state may live is `STATE.md`. How a component looks is its board's (`docs/design/v7/COVERAGE.md`) and the owner's
(`docs/design/v7/DECISIONS.md`); these are the rules of the code's shape. Section 7 is the rule for the words the app shows in settings and
settings-like places, components and modules alike.

## 1. Props down, events up

- A view takes typed props and returns markup. It reads no data, keeps nothing, and gives the same markup for the same props.
- A screen draws a component from props, from a Source's value, and draws it again when the value changes.
- What a person does comes back as an event of the kit's one map, `UiEvents` (`events.ts`): a bubbling `CustomEvent` on the
  component's root, named `ui:…`, dispatched with `emit(el, name, detail, cancelable)`. A screen listens once on a container with
  `kit.on(root, name, handler)` (or `addEventListener`), and turns the event into a command on its Source.
- Where an action follows (a Switch turning on, a tab chosen, the composer sending), the event is cancelable, and a listener that calls
  `preventDefault()` keeps the component as it was.
- A new event is added to `UiEvents` (name and detail type) before anything dispatches it. Never dispatch a string the map does not
  name; never put a callback in props where an event would do.

## 2. Every component has a contract

Beside its view, every component exports `contract = defineContract<Opts>({ … })` (`contract.ts`):

| Field | What to write |
|---|---|
| `name`, `folder`, `layer` | its public name (its `data-kit`), its folder, where it stands in the kit's order |
| `summary` | one or two plain sentences: what it is for |
| `exports` | the functions of `kit.html` the folder owns (the component, and parts the app draws on their own) |
| `props` | every prop of its options type, each with what it does; the compiler fails when one is missing |
| `events` | the `ui:` events it dispatches |
| `states` | the ARIA and data attributes that say its state |
| `parts` | its named parts (`data-kit-part`) and the pieces with a name of their own |
| `tokens` | the v7 tokens its CSS reads |
| `a11y` | how a keyboard and a screen reader meet it |
| `boards` | the approved boards the lab compares it on (`tests/lab/boards.json` ids) |

`contract.test.ts` checks it against the code: each event is in the map and each event the behaviour dispatches is listed; each token
is one `tokens.v7.css` declares, and every token the CSS reads is listed; each board is one the lab compares; each part is drawn; the
root carries `data-kit="<name>"`; and every function of `kit.html` belongs to exactly one contract. The article (`pnpm kit:docs`) is
written from the contracts and the folders' files, so a contract that lies is a doc that lies.

## 3. One folder per component

```
components/v7/<name>/          <name> is the public name in kebab-case (AskCard: ask-card)
  <name>.ts                    the view (typed props to markup) and the contract
  behaviour.ts                 keys, focus and pointer, wired by wire.ts (only when it has any)
  <name>.css                   its look: tokens only
  <name>.stories.ts            the lab's states of it (id kit/<name>)
  <name>.test.ts               describe('story: …') and describe('scene: …')
```

- A small sibling that only exists inside another (a Card's Row, a Disclosure's Steps, the chrome's TitlePill) is a part of its
  parent and lives in the parent's folder.
- `index.ts` is the barrel: everything the app uses is reached through `@boopis/ui` (`kit`, `kit.html`, the types). Nothing outside
  the kit imports a component's file.
- `wire.ts` is a registry: it imports each `behaviour.ts` and wires it by selector, in a fixed order. Behaviour goes in the folder,
  never in `wire.ts`.
- `kit-v7.css` imports each component's CSS in the kit's cascade order. A new component's file goes after the ones it builds on.
- **What every component's CSS keeps**, with its reason. `src/guards/kit-css.guard.test.ts` reads the sheets, `src/lab/kit-look.test.ts` draws the parts in Chromium.
  - Values are tokens, so a theme or a mod changes them in one place.
  - A hover look sits behind `(hover: hover) and (pointer: fine)`: on a touch screen it would stay after the tap.
    Four looks do not: the mark, the held row's Edit, the search hint and the hover bar. The guard names them; none may join.
  - A press is `scale(.96)`, but colour alone in a container's corner (a scale breaks the equal insets) or while the control's menu is open
    (it would move the menu's anchor). An IconButton still scales in a corner: its own sheet loads later and wins.
  - Nothing that holds other parts is clipped to its corner: it is drawn as a frame, since an orb, a flag or a shadow may reach past its
    edge. Only a leaf (a control, a picture) may be clipped, and today only Screen's picture is.
  - A focus ring stands inside a track, a row or a box that clips. Outside, it would be cut or cross its container.
- **The guards' red lists.** `GUARD_WRITE=shrink pnpm exec vitest run src/guards` lowers `src/guards/red.json` once a listed case is fixed.
- The foundations stay at the root: `base.css` (what every component inherits), `util.ts`, `events.ts`, `contract.ts`, `theme/`.

## 4. Test levels, named everywhere

| Level | What it proves | Where | Run |
|---|---|---|---|
| **Story** | props in, markup and states out | `describe('story: <Name>')` in `<name>.test.ts`; the lab's `<name>.stories.ts` | `pnpm test` |
| **Scene** | behaviour in jsdom: keys and clicks in, events and ARIA out | `describe('scene: <Name>')` in `<name>.test.ts` | `pnpm test` |
| **Play** | the whole app in a real browser | `tests/smoke/` | `pnpm test:smoke [part]` |
| **Board** | the screen is the approved board, dark and light | `tests/lab/boards.json` | `pnpm lab:board <board> \| --all` |

The lab's checks (`pnpm lab:check`, `pnpm lab:static`) run every story's every state through the design system's rules and its
screenshots. A change to the kit's shape must leave the goldens, the stories and the board numbers as they were.

## 5. A new component, step by step

1. Check the kit: a variant of an existing component (a new prop, a new value) is better than a new one. The boards decide.
2. Make the folder `components/v7/<name>/`. Write the view: an `…Opts` interface with every prop, a function that returns markup
   with `kitAttrs('<Name>', …)` on its root and `partAttrs('<Part>')` on its named parts. State goes in ARIA and data attributes.
3. Write the contract under the view. List every prop, the events, the states, the parts, the tokens and the boards.
4. If it has keys, focus or pointer behaviour, write `behaviour.ts`: a `wire…(el)` that changes attributes in place and dispatches
   through `emit`. Add one line to `WIRES` in `wire.ts`. Add any new event to `UiEvents` first.
5. Write `<name>.css` from tokens only, and import it in `kit-v7.css` after what it builds on.
6. Export it from `index.ts`: the function in `html`, its options type, its variants in `kitVariants`.
7. Write `<name>.stories.ts` (id `kit/<name>`; at least `typical` and `long`, the forced hover, focus and pressed states of anything
   interactive) and `<name>.test.ts` with its story and scene cases.
8. Run `pnpm typecheck`, `pnpm test`, `pnpm lab:static`, `pnpm lab:check --story kit/<name>`, and `pnpm lab:board` for the boards it
   stands on. Then `pnpm kit:docs` and read its section of the article.

## 6. A new state, a new Source

- **A new state of a component**: decide where it lives (`STATE.md`). If it is the element's, add the attribute to the view (from a
  prop), change it in the behaviour, add it to the contract's `states`, and test it in a story and a scene.
- **Wiring a Source**: the Source's interface goes in `src/data/provider.ts` (a `Watch`, a `Feed`, commands), both providers implement
  it, and the screen module reads it and draws kit components from its values. The component does not change: it gets props and
  dispatches events, and the module turns the events into the Source's commands.

## 7. Copy

Every word the app shows, everywhere: every page, row, form, dialog, menu, notice, toast, error, tooltip, `aria-label`, empty state
and placeholder, the host's error catalog and the providers catalogue (the owner, 27 and 29 November 2026: "how many times do i need
to say i don't want this verboseness in the app? nowhere."). Thread and chat content (a bot speaking), words sent to a model, text a
board draws word for word, Settings › Diagnostics' report and the log are not copy in this sense. `pnpm copy:check`
(`tests/copy/copy-check.mjs`, run by `pnpm test`) blocks what breaks rules 2, 3 and 6 to 8 mechanically; its allowlist holds only
board-drawn and legal words, each with its reason.

1. **The label carries the meaning.** Add a hint only when the label cannot stand alone.
2. **A hint is one short sentence**, at most about ten words. No second sentence.
3. **Say what it does for the person, not how it works.** No mechanics, edge cases, billing internals, file formats or
   implementation words.
4. **Do not restate** the label, the control or the current value. Do not explain how to clear a field ("Empty it to remove…") or
   that a switch turns something on.
5. **Defaults show as the control's value or placeholder**, not in prose.
6. **Notices and confirmations:** one sentence, plus the action. A destructive confirm lists only what is lost, a few words each.
7. **Empty states:** one quiet line.
8. **Never** explain how boopis decided something ("X, so Y"), name the person's environment (desktop, window manager, distro,
   keyring program, GPU driver, the web view) outside Diagnostics, argue with benchmarks, sources or prices, justify a default, put a
   second thought in parentheses, chain colons, or capitalise "(Optional)" mid-label. An error is one sentence: the innermost reason.
9. **Write plainly**, in sentence case as the app does. Add no new claims, and keep every fact the person needs in order to decide
   (that a delete cannot be undone, that something leaves the computer).

For example, "Cap per run": the hint "Pauses and asks you when it's reached.", the placeholder "No cap".

## 8. Buttons

One rule for every Button, in every container. The Button's own CSS keeps it, so no caller can break it. `pnpm lab:check`
(`button.rule`, probe-v7.js) reads it on every story and state, at the lab's widths and in the 960 × 640 window, and blocks on it.

1. **The label is centred**, across and on its optical vertical centre, within 1 px. It never touches or crosses the padding: the
   label box stays at least the button's `--pad-btn*` from each edge.
2. **A button never shrinks below its label plus its padding**, in a flex row or a grid, in any container (`min-width: max-content`
   in `button.css`). A container that is too narrow scrolls or wraps its buttons; it never squeezes them.
3. **Buttons in one action group** (siblings) **share a height and a size, and their edges line up.** Side by side they are equal
   widths, each as wide as the longest label needs (or wider, where the group sets a minimum), with their tops level. Stacked they are
   one width, on one left edge. The group is centred on its page's axis (SetupPage's actions are).
4. **A disabled button keeps the exact size and position it has enabled.** Only its colours change.

## 9. Terms

The kit uses these words in one sense each. The article (`pnpm kit:docs`) prints this table.

| Term | What it means here | Where it is |
|---|---|---|
| **component** | One thing the kit draws, under one public name (Button, AskCard, Dock). Its root carries `data-kit="<Name>"`. Each has a folder of its own. | `components/v7/<name>/` |
| **view** | The function that turns typed props into markup: `button(o: ButtonOpts): string`. It reads nothing and keeps nothing; the same props give the same markup. | `<name>/<name>.ts` |
| **part** | A named piece of a component that the lab and the app can find (`data-kit-part="SegmentedItem"`), or a small sibling that only exists inside it (a Card's Row, a Disclosure's Steps). A part lives in its parent's folder. | the parent's view |
| **behaviour** | What a component does with keys, focus and the pointer, wired once per element by `wire.ts`. It changes ARIA and data attributes and dispatches events; it never redraws the component. | `<name>/behaviour.ts` |
| **props** | The typed options a view takes (`ButtonOpts`). Props go down: a screen draws a component from props, and draws it again with new props when its data changes. | the view's `…Opts` type |
| **event** | What a component says came up from the person: a bubbling `CustomEvent` on its root, named `ui:…`, cancelable where an action follows. The one list is `UiEvents`. | `components/v7/events.ts` |
| **contract** | What a component promises, as a typed const beside its view: its props (each described), events, states, parts, tokens, a11y and boards. Tests check it against the code. | `export const contract` in the view; `contract.ts` |
| **state** | What is true of a component now (on, open, running, chosen). It lives in one of four places: the element, the module, a Source, or the host. | `STATE.md` |
| **source** | A part of the data provider that a screen reads and commands: a `Watch`, a `Feed`, or a set of commands (`TeamPlansSource`, `ParkedSource`). The mock and the live provider implement the same ones. | `src/data/provider.ts` |
| **host** | The Tauri app around the web view: its commands (`secret_set`, `dictation_start`) and its events. The web view never holds a secret. | `src-tauri/`, `src/host/` |
| **story** | The first test level: props in, markup and states out, in vitest. `describe('story: …')` in a component's test file. The lab's stories (`<name>.stories.ts`) draw the same states for people and for the checker. | `<name>/<name>.test.ts`, `<name>/<name>.stories.ts` |
| **scene** | The second test level: the behaviour in jsdom, keys and clicks in, events and ARIA out. `describe('scene: …')`. | `<name>/<name>.test.ts` |
| **play** | The third test level: the smoke in a real browser, the whole app running (`pnpm test:smoke`, parts such as `controls`, `keys`, `axe`). | `tests/smoke/` |
| **board** | An approved image of a screen. `pnpm lab:board` draws the board from its source beside the app's story and measures the difference; a component's contract names the boards it stands on. | `tests/lab/boards.json`, `docs/design/v7/boards/` |
| **token** | A named value of the design (a colour, a length, a duration) declared on a v7 root by `styles/tokens.v7.css`, which `pnpm tokens` writes from `tokens.v7.json`. A component's CSS reads tokens only. | `src/styles/tokens.v7.{json,css}` |

Two more words the code uses:

- **wire**: `kit.<name>(opts)` returns the element already wired; `kit.html.<name>(opts)` returns the markup, and `kit.wire(root)`
  wires everything under a root once (a screen that writes markup itself calls it after).
- **layer**: where a component stands in the kit's order (control, inline, row, block, surface, thread, compose, dock, notify).
  Each layer builds on the ones before, and the article teaches them in that order.
