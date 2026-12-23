# Build notes

## Phase 1: everything that runs without the Herdr window

What exists: `mods/architect/core/*.js` (pure ES modules), `mods/architect/d2/classes.d2`, `mods/architect/bin/architect.mjs`,
`scripts/sync.sh`, `scripts/install.sh`, `test/*.test.mjs` (`npm test` = `node --test test/*.test.mjs`),
the sample plan `test/fixtures/csv-export/plan.md`.

The SVG fixtures in `test/fixtures/svg/` are raw d2 0.11.0 output (embedded fonts and masks intact) of the four views of the
sample plan, compiled with the generated dark theme and `classes.d2` through `d2Args({input: "-", output: "-"})`.
`test/fixtures/d2-stderr/` holds real d2 stderr for a compile error and a deprecation warning.

## Decisions taken

- **Colours reach classes.d2 through d2 variables.** d2 0.11 rejects theme colour codes (`stroke: B1`) in styles, so the
  generated theme file defines `arch-*` variables (`arch-new`, `arch-line`, …) next to `d2-config.theme-overrides`, and
  `classes.d2` uses `${arch-new}`. `classes.d2` therefore only compiles after a theme file.
- **The d2 input is one concatenated text** (theme + classes + view source), not an import. `assembleD2Input` returns the
  line where the view starts so d2's line numbers map back to the d2 block and to plan.md. The CLI pipes it through
  stdin/stdout (`d2 - -`); the mod may write it to a file instead (`d2Args` takes paths).
- **classes.d2 holds two globs besides the classes**: containers get their label inside the top-left corner at 18 px
  (dagre put the label above the box, where incoming edges crossed it), and `sql-table` headers get the surface colour
  instead of d2's bright white header. These are vocabulary, not author styling.
- **Theme mapping**: `themeRoles(colors, {dark})` reads Herdr `theme()` keys (background, canvas, foreground, muted, dim,
  raised, popover, accent, ansi1 red, ansi2 green, ansi3 yellow, ansi5 purple for external). Translucent colours are flattened
  onto the background; the line colour is foreground mixed 32 % into the background (Herdr's `border` is #ffffff18, too faint
  for lines). Base theme 200 when dark, 0 when light. The CLI uses the built-in ink colours, or a light default with `--light`.
- **Kind `external`** is a dashed rectangle in the theme's purple; status classes override its colour.
- **Masks**: kept for the `image()` SVG route, stripped for rsvg-convert (SPIKE.md F). When stripping, the label wash is made
  opaque (d2 uses 0.86), otherwise lines showed through edge labels.
- **d2 0.11 deprecations**: `sequence_diagram`, `sql_table`, `primary_key`, `foreign_key` warn in d2 0.11; the sample uses
  `sequence-diagram`, `sql-table`, `primary-key`, `foreign-key`. Lint passes every d2 warning on as a warning.
- **Views are matched by id (position) in diffs.** Inserting a view shifts later ids; they then show as changed. Objects
  count as changed when their label *or* their applied classes differ (a status change is worth outlining).
- **Lint additions the spec did not list**: missing title (error), missing goal (warn), unknown `##` section (warn), a section
  written twice (error), a step number used twice (error), `depends` tokens that are not numbers (error),
  `theme-overrides` inside a view counts as inline colour. The forbidden style keys are fill, fill-pattern, stroke,
  font-color, font, font-size, bold, italic, underline, text-transform; `stroke-dash`, `opacity`, `border-radius` are allowed.
- **Leaf shapes** are shapes without child shapes in the SVG, so a container does not count against the budget, and an sql
  table counts once. In a sequence diagram the actors are counted through their lifelines.
- **`touches`** accepts any shape or connection id of any view; the rule is skipped when a view did not compile.
- **`render` requires `--out`** (the spec lists it without brackets). It writes `V<n>.svg` (fonts rewritten, masks kept) and
  `V<n>.png` (rsvg-convert, scale 2 by default, `--scale N`), and exits 1 when a view does not compile.
- **`open`** runs `herdr-app do tab.new --name Plan --mod architect --props {plan, terminal, cwd}`; `--dry-run` prints the
  argv as JSON (used by the tests). `terminal` is `$HC_TERMINAL_ID` or null.
- **`mods/architect/package.json`** declares `"type": "module"`, so Node (20 included) loads `core/*.js` as ES modules when the
  CLI runs from the synced copy outside the repo. Whether Herdr minds a package.json in a mod folder is not tested.
- **sync.sh** skips `herdr-app check` while there is no `main.js`, and excludes the `jsconfig.json`/`gpui-kit.d.ts` files that
  check writes. I ran it once (no `main.js` existed in `~/.config/herdr-app/mods/architect`); `herdr-app status` showed no
  errors afterwards. I did not run install.sh (it links `~/.local/bin/architect`).
- Environment overrides for tools: `ARCHITECT_D2`, `ARCHITECT_RSVG`, `ARCHITECT_FC_MATCH`, `ARCHITECT_HERDR_APP` (a path that does not exist counts
  as not installed).

## Not fixed in the renders

- A long chain in `direction: right` (the sample's "What order" view) renders about 5:1 wide; that is the author's layout choice.
- dagre routes the removed "Nightly CSV mail" edge as a curve that enters the Backend container from outside; ELK avoids
  curves but makes the "what changes" view much taller and placed one label beside the wrong edge, so dagre stays the default.
- A container label inside the top-left corner sits close to the container's first child.

## Phase 2: the Plan tab (mod UI)

What exists: `mods/architect/mod.json`, `main.js` (one View with three faces chosen by `props.kind`: the tab, the comment
popup, the agent picker), `ui/*.js` (`plan-tab.js` controller, `layout.js` rail/centre/side/footer, `diagram.js`,
`comment.js`, `pick-agent.js`, `pipeline.js` d2/rsvg runs, `files.js`, `bus.js`, `style.js`), `icons/*.svg`.
New pure core: `core/session.js` (versions, draft, send record) and `core/viewport.js` (fit, zoom, pan), both tested.
Tests: 176 (was 143). Screenshots of every verified state: `spike/shots/p2-*.png`.

### Decisions taken

- **Popups talk back through module scope** (`ui/bus.js`): copies of one mod share the module, and a tab task woken by a
  promise the popup resolves redraws with its own cx (AGENTS.md "Keep in mind"). No shared.json traffic, no file polling.
- **Hover and click use one hit layer** over the picture plus core `hitAt`, not one element per object. GPUI hover on
  overlapping boxes (containers, curved-edge boxes) was not something to rely on; `hitAt` already prefers edge labels, then
  the smallest shape. Connections are outlined on their label box.
- **ClickEvent has no position**, so popups open at the pointer (`openOverlay` popup default) rather than at the object.
- **Steps and decisions**: a click on a step selects it (outlines its touches, shows detail); its comment is a "Comment on step"
  button in the expanded row. A click on a decision's question opens the comment popup; its option buttons choose. Spec said
  "clicking a step opens a comment popup"; that collides with "selecting a step".
- **Picture**: SVG via `image()` shows at once, then the rsvg PNG (scale 2, 4 once zoomed past 1.5x of the viewBox) swaps in.
  PNG sides are capped at 9000 px. Renders are content-hashed under `data/architect/<key>/renders/` with a `.json` holding d2's
  exit and stderr, so warnings survive the cache. Files older than 7 days are pruned on open.
- **Fit**: whole diagram, column width, at most 74 % of the column height, never upscaled past 1:1. The frame is only as tall as the
  picture (the 5:1 "What order" view gets a short frame, not an empty box) and grows up to that maximum when zoomed.
  Zoom 1x..6x by toolbar, ⌘/ctrl-scroll, pinch, keys = - 0; pan by drag or plain scroll only while zoomed.
- **Versions** (`core/session.js`): v1 until the first send; the first change after any send (review or approval) is the next
  version, diffed against `snapshots/v<sent>.md`. A send clears the draft. Answers to decisions the plan no longer has are dropped.
- **Decision ids** are now the ones the agent wrote (`D3` stays D3); positional ids only for headings without one. Duplicate ids
  are a lint error.
- **`touches`** canonicalises connection ids (`core/hits.js canonicalObjectId`): `(gateway.limiter -> gateway.router)[0]` and
  `gateway.limiter -> gateway.router` both match d2's `gateway.(limiter -> router)[0]`.
- **Shape budget** skips root text/Markdown shapes with a constant `near` (`core/lint.js nearTextShapeIds`, a small brace scanner).
- **Tables with a status**: d2 paints sql-table rows with the stroke colour. `classes.d2` globs (`&shape: sql-table` +
  `&class: <status>`) put the status colour on the header and keep the rows on the surface colour. Verified by PNG and by
  `test/vocabulary.test.mjs` against real d2.
- **Diff of a view that stopped compiling** shows "the diagram changed", not every object removed (core fix + test).
- **mods/architect/package.json is harmless**: `herdr-app check` passes, `herdr-app status` shows no errors with it installed, and
  the CLI runs from the synced copy (`node ~/.config/herdr-app/mods/architect/bin/architect.mjs check …`). Kept.
- **Palette entry** "Architect: open plan" opens a tab without props; the tab then looks for `.architect/plan.md` in the folders
  (and git roots) of the active space's panes, opens it when there is exactly one, else lists them.
- **Test hooks** (only with `props.debug === true`): `herdr-app do architect.debug` applies `data/architect/debug.json`
  (view, step, hover, zoom, choose, comment, openComment, issues, send, pickAgent); `props.simulate: "no-d2" | "no-rsvg"`.
- AGENTS.md "When the review arrives" now describes the real review text (targets, unanswered decisions, approval line).

### Changes after review (owner-approved)

- **Checks advise, never gate**: errors add "N errors in checks" next to the primary button (`core/session.js checksWarning`);
  Send is unchanged; Approve with errors opens one confirmation dialog (`ui/confirm-approve.js`) naming the count. Shots p3-01, p3-02, p3-06.
- **Step click selects, "Comment on step" comments**: now in SPEC.md. Selecting scrolls the right column to the step
  (`ScrollHandle.scroll_to_item`; step rows are direct children of the scroll area). Shot p3-05.
- **Readable minimum scale** (`core/viewport.js startScale/readableScale`, `MIN_TEXT_PX = 11`, measured against
  `parseHits(...).fontSize`, the median SVG text size): a view opens at max(fit, readable), aligned to its start, pans along the
  overflowing axis (drag; shift-scroll or horizontal scroll for wide, plain scroll for tall), shows edge fades and a "… for more"
  pill, and "−" zooms out to the whole (`minZoom`). The fixture's "What order" opens at 69 % instead of 43 %. Shots p3-03, p3-04.
- **Change tags** are placed by `core/viewport.js placeTag`: outside the top-right corner, else top-left, bottom-right,
  bottom-left, avoiding edge label washes and shape label texts (`textBox`, new in `parseHits`) and earlier tags. Shot p3-05.

### Known limits

- Two Plan tabs on the same plan each keep their own in-memory session and both write `state.json`; the last write wins.
- `readTextFile` stops at 1 MiB, so an SVG over 1 MiB is recompiled on every open (still shown).
- A view whose fit is just under readable (the fixture's "What changes": 65 % fit, 69 % readable) now opens a little cut off at the bottom, with the scroll hint.
- Shape label boxes for tag placement are estimated from text length (0.56 em per character), not measured.
- The prose Markdown ignores the muted text colour (TextView draws in its own foreground).
- Light theme not screenshotted (the user's window is dark); colours all come from `theme()`.
- Not exercised with real input: hover, click, typing, pinch, wheel, drag (see MANUAL-TEST.md).
