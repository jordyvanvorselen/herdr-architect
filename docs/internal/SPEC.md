# herdr-architect: build spec

Authoritative design for v1. Evidence for every technical choice is in `SPIKE.md`. Where this spec and SPIKE.md disagree, stop and report instead of guessing.

## Product

A mod for the Herdr desktop app. An agent writes an architecture plan as one Markdown file with D2 diagrams. The mod shows it in a "Plan" tab as a set of views, the person reviews it in place (answers decisions, comments on nodes, arrows, steps), and one button sends the review to the agent's terminal. When the agent revises the plan, the mod shows what changed.

## Layout of the repo

```
mods/architect/            the mod, self-contained; scripts/sync.sh copies it to ~/.config/herdr-app/mods/architect
  mod.json  main.js  ui/*.js
  core/*.js               pure ES modules: no imports from "herdr", "gpui-kit", node:* . Used by the mod AND the CLI.
  bin/architect.mjs       the CLI (Node >= 20, zero dependencies); imports ../core
  d2/classes.d2           the shared visual vocabulary (classes only, colours come from the generated theme file)
  AGENTS.md  reference/*.md  examples/*/plan.md      the guide agents read (written by the docs phase)
test/*.test.mjs           node --test, covering core/ and the CLI
scripts/sync.sh  scripts/install.sh
docs/internal/            this spec, SPIKE.md, BUILD-NOTES.md, MANUAL-TEST.md
spike/                    the first experiments (history, not shipped)
```

Symlinked mods never hot-reload (SPIKE.md), so development uses `scripts/sync.sh` (copy). Never write generated files into the mod folder at run time: it reloads the mod and wipes its state.

## Where things live at run time

- Plan: `<worktree>/.architect/plan.md` (one active plan per worktree in v1).
- Review sent to the agent: `<worktree>/.architect/review.md` (overwritten per send).
- Mod state: `~/.config/herdr-app/data/architect/<plan-key>/` where plan-key is a short hash of the absolute plan path: `renders/<hash>.png|svg`, `snapshots/v<N>.md`, `state.json` (current version number, draft comments, chosen decision options, what was sent).
- The person's standing preferences: `~/.config/herdr-app/data/architect/AGENTS.local.md`. Never written by us.

## The plan file

```markdown
# <Plan title>

> Goal: <one sentence>

## Decisions
### D1: <question for the person>
- (recommended) <option>
- <option>
<optional context paragraph>

## Views
### <Kind>: <Title that states the claim>
<optional prose>
\`\`\`d2
<d2 source: structure and classes only>
\`\`\`

## Steps
1. <step title>
   - depends: 1, 2
   - touches: <d2 object id>, <d2 object id>
   - pr: A
   <optional detail lines>

## Risks
- <risk>
```

- `Views` and `Steps` are required; `Decisions` and `Risks` are optional. Section order is fixed.
- A view has exactly one d2 block. `<Kind>` is a free label chosen by the agent (What changes, How it flows, What order, What data, What states, or anything else that fits). The first view should be the "what changes" view.
- Stable ids: decisions `D1…`, views `V1…` by order, steps by number, diagram objects by their d2 id (shapes `a.b`, connections `(a -> b)[0]`, as they appear base64-encoded in the SVG).
- Authors never write colours or fonts. They apply classes: kinds `service`, `store`, `queue`, `person`, `external`; statuses `new`, `changed`, `removed` (no status class = unchanged). Both work on shapes and connections.

## Rendering (decided by the spike)

1. Build the d2 input: generated theme file (theme-overrides from Herdr's `theme()`; a built-in dark default for the CLI) + `d2/classes.d2` + the view's source.
2. Run d2 with `--font-regular/--font-bold/--font-italic/--font-semibold` pointing at macOS Arial TTFs, then strip the embedded `@font-face` and rename d2's font families to Arial. This is the only route that gave correct text.
3. Parse hit regions (shapes, connections, sequence messages, with their applied classes) from the SVG; port `spike/mod/architect-spike/d2hits.js`.
4. Rasterise with `rsvg-convert` at scale 2 when it is installed (scale 4 when zoomed past 1.5x); otherwise show the SVG with `image()`.
5. Write each render under `data/architect/<plan-key>/renders/` with a content-hash file name (image() caches by path). Cache by hash of source + theme + scale.
6. Watch `.architect/` with `watchFolder`, debounce 150 ms.

All of step 1 to 3 except the actual process spawning and file IO belongs in `core/` (argument lists, input assembly, SVG post-processing, hit parsing) so the CLI and the mod share it.

## Lint: `architect check`

Errors (exit 1) unless marked warn. Every message names the view/step and says what to do, for example: `V2 "How it flows" has 12 shapes; the budget is 9. Split it into an overview and a detail view.`

- Structure: required sections, fixed order, one d2 block per view, decisions have 2 to 4 options and at most one recommended.
- Each d2 block compiles (run d2; report its error with the view id).
- Budget: more than 9 leaf shapes in a view warns, more than 12 is an error (sequence diagrams: actors count, messages do not; warn above 10 messages).
- Every connection has a label.
- Only known classes; no inline colour or font styling (`style.fill`, `style.stroke`, `style.font-color`, `style.font`…); no `d2-legend`; no remote icons.
- View title states a claim: warn when the title is missing, repeats the kind, or has fewer than four words.
- Steps: `depends` refer to existing steps and form no cycle; every `touches` id exists in some view.
- Warn when no object anywhere carries `new`, `changed` or `removed`: the plan shows nothing changing.
- Warn when the first view's kind is not a "what changes" view.

## CLI: `architect`

`check [plan]`, `render [plan] --out <dir>` (PNG per view, so an agent can look at its own diagrams), `open [plan]` (opens the Plan tab in Herdr with props `{plan, terminal: $HC_TERMINAL_ID, cwd}`), `init` (writes a skeleton plan), `guide` (prints the path of AGENTS.md). Default plan path: `./.architect/plan.md`. `scripts/install.sh` syncs the mod and links `~/.local/bin/architect`.

## The mod UI (see the "Diagram-first" sketch described below)

Full tab, three columns plus a footer:

- **Left rail**: plan title, version (v1, v2…), goal, the list of views (kind as label, claim as sub-line, a dot on views changed since the last sent review).
- **Centre**: the active view: kind and position ("View 2 of 4"), the claim as heading, prose (Markdown), the diagram with hit overlays. Hovering a node or arrow outlines it; clicking opens a comment popup at the pointer. Zoom and pan. The diagram opens fitted to the column, except that it never shrinks below the readable scale: the diagram's typical label text (median font size of its SVG text) must render at 11 px or more. When fitting would go below that, it opens at the readable scale aligned to its start (left for wide, top for tall), pans along the long axis (drag, scroll), shows a fade on each edge with more picture and a "… for more" hint, and can be zoomed out to the whole. The scale decision lives in `core/viewport.js`. A banner "Since v<N>: …" when the view changed, with changed/new/removed objects outlined and tagged; a tag sits just outside the object's top-right corner, or the next corner that covers no label.
- **Right column**: decisions (question + one button per option, the recommended one marked; the chosen one highlighted), comments so far (each with its target, removable), steps (number, title, PR). Clicking a step selects it: it outlines the objects it touches in the active view, expands its detail and scrolls the column so the detail is in view; commenting on a step is the separate "Comment on step" button in the expanded row. Clicking a decision's question opens its comment popup. The column scrolls independently of the footer.
- **Footer**: state of the origin agent, the lint result (run core lint in the mod, same messages as the CLI), and the primary button: "Send review · N decisions, M comments", or "Approve plan" when there is nothing to send. Failing checks never block the person: with errors, the footer shows a warning next to the button ("1 error in checks", click opens the checks list), Send works as usual, and Approve asks once for confirmation naming the number of errors. The checks are advice for the agent, not a gate.

Behaviour:

- **Send review** composes a Markdown review (decisions with the chosen option, comments each quoted with its target: view id + object label, or step number), writes it to `.architect/review.md`, snapshots the current plan as the reviewed version, and delivers it with `hc send <origin terminal>`. If the origin terminal is unknown or gone, let the person pick one of the agents in the current space. If it is alive but runs no agent, ask first: a shell would run the pasted text as commands. The dialog offers the agent picker (the default), sending anyway and cancelling. Surface hc errors as a toast.
- **Approve** sends a short approval message naming the version.
- **Revisions**: when plan.md changes after a send, the version increments. Diff against the last sent snapshot: views by source, objects by id and label (new / removed / changed), steps and decisions by id and text.
- State survives hot reload and app restart (state.json + localStorage as AGENTS.md prescribes).
- Follow ~/.config/herdr-app/AGENTS.md strictly: theme() colours only, native animation only, fresh cx in every callback, `herdr-app check` passes, cleanup in close() within 250 ms, gentle timers, mod.json with `"place": "none"`, `"focusable": true` and a palette entry "Architect: open plan".

## Out of scope for v1

A "Plan" button next to Files and Changes (needs clones of the shipped layout and tab bar), text-selection comments on prose, several plans per worktree, bundling a custom font, other platforms than macOS.

## Conventions

- Zero runtime dependencies. Plain modern JavaScript, small modules, descriptive names.
- Prefer explanatory tests over code comments: when tempted to explain *why* in a comment, encode it in a test name instead. Comments only for unusual workarounds (several spike findings qualify: say which SPIKE.md finding).
- Tests: `node --test`. Core logic needs thorough tests (parser, lint rules, review composer, diff, SVG post-processing and hit parsing against real d2 fixtures).
- Do not commit or push. Do not touch shipped Herdr mods, layouts, keys or settings. Never send text to a terminal you did not start.
