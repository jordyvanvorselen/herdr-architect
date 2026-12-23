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

## Spike: GitHub calls for inspections

- `docs/internal/SPIKE-INSPECT.md` now holds the verdicts for the six "To verify by spike" assumptions, the call sequences (round 1, round 2, read-back) and a manual test (M1–M12). Nothing was posted: docs, schema introspection and read-only queries only.
- **File-level comments need GraphQL**: pending review, then `addPullRequestReviewThread` (`subjectType: FILE` or `LINE`) per comment, then submit. Neither REST reviews nor `addPullRequestReview(threads:)` accept file-level comments. All-or-nothing comes from deleting the pending review on failure, plus a `.architect/inspect-<pr>.publishing` marker for crash recovery.
- **Resolving needs PR authorship or write access**, not thread authorship. The confirm pre-ticks only where `viewerCanResolve` is true and disables the rest with a reason. Threads are resolved after the submit succeeds.
- **Own PR**: `viewerDidAuthor` means the confirm offers Comment only (Approve per the docs; Request changes is left to manual test M7).
- **exec has no stdin**: GraphQL bodies go through a JSON file under the app folder and `gh api graphql --input`. On exit 1, gh still prints partial `data` with `errors` on stdout; exit 4 means not logged in.
- **Round 2 with nothing to say**: with no replies, no new comments and verdict Comment, no review is posted, only resolves.
- Commentable lines are computed offline from `gh pr diff`. Path fallbacks for deletions, renames and binaries are written down, and comments stay single-line.

## Inspections, step 2: parser, stored diff, placement, checks, draft state, CLI

What exists: `core/inspection.js` (parser, document-type detection, object helpers), `core/diffmap.js` (the stored unified diff),
`core/placement.js` (anchor syntax and where a comment lands), `core/inspection-lint.js` (the Checks section), inspection functions
at the end of `core/session.js`, `diffInspections` in `core/diff.js`, `skeletonInspection` in `core/skeleton.js`, and the CLI
(`check`/`render`/`open` take an inspection, `init --inspect <pr>`, `--inspect <pr>` as a path shorthand on every command).
Fixtures: `test/fixtures/inspect-{small,large,round2,plan-vs-actual,broken}/`, each an `inspect-<pr>.md` with its `inspect-<pr>.diff`;
the four good ones pass `architect check` with no warnings. Plans parse, lint and diff exactly as before (all earlier tests unchanged).

### Decisions taken

- **The stored diff is `.architect/inspect-<pr>.diff`**, the output of `gh pr diff <pr>`. File list, statuses (new, changed, removed,
  renamed), binaries and commentable lines all come from it, so `check` and placement stay offline. Commentable: RIGHT = added and
  context lines, LEFT = removed lines only (SPIKE-INSPECT.md 3). No stored diff: one warning saying the exact `gh pr diff` command,
  and the diff rules are skipped. Unverified: `gh pr diff` on PRs beyond GitHub's diff size limit.
- **Anchor syntax**: `<level> <path>[#symbol][:line]`; a line is `42`/`R42` (after the change) or `L42` (before it, for removed lines),
  ranges `40-42` parse and are checked line by line (the spike keeps published comments single-line; publish may use `line` only).
  A `module` anchor may name a folder; it lands on the folder's first changed file.
- **Placement never drops**: own anchor, else the object's anchor (clicked view first), else the object's first changed file, else
  the PR's first file (`guessed: true` with a `reason`). Lines outside the diff, binaries and symbols whose declaration is not in the
  diff go file-level with a reason; the symbol is kept so the text can name it. Declarations are found by a small heuristic
  (`declares`: declaration keywords, or a method header ending in `{`, `:`, `=` or `(`).
- **New view list lines** next to `anchor` and `verdict`: `- files <id>: <paths/globs>` and `- aside <id>: <paths/globs>` (set aside).
  The spec's "changed file in no anchor and no set-aside group" needs to know a module's files and which box is set aside; these give
  the tab its per-module file list and the popup its "other files of the module". Globs: `*`, `**`, `?`; a plain path is a folder too.
- **Findings**: fields `anchor, object, real, unfixed, fix` (known keys only, at the top; the rest is the published text, lists included).
  **Drift findings** carry `- verdict: <plan verdict>[, note]` instead of the triage fields. **Published**: `thread, verdict, reply,
  actual, anchor, object`, the posted text as `>` lines, any other text as `note` (used for "written on GitHub directly"). Ids as written
  (F7 stays F7), positional otherwise. Verdicts accept text or symbol, with an optional `, note`.
- **Lint beyond the spec**: title must be `# PR #<n>: <title>` (error), file number mismatch, header parts and file count vs diff (warn),
  unknown/duplicate/out-of-order sections, an object anchored twice, anchor/verdict/files on objects the view lacks, empty or
  non-matching file groups (warn), finding without comment text or without anywhere to land (error), Published in round 1 or round 2
  without Published (warn), published without thread or quote (warn). **A symbol the diff never mentions only warns** (the spec says
  error): the spec itself lands such a comment file-level, so it is not wrong. Uncovered changed files are one grouped warning.
  "First view is What changes" and "nothing changing" stay plan-only.
- **Document type**: `# PR #<n>` title, or Findings/Published without Steps, is an inspection; everything else is a plan.
- **`open`** names the tab `PR #<n>` and passes the same props as for plans (`{plan, terminal, cwd}`); the tab detects the type from the file.
- **Session**: finding state open/kept/dismissed (+ "published" for findings published this round); editing keeps. Approve is the
  round-2 default only when every published comment is settled (fixed as stated and still ticked, accepted, or let go) and nothing new is
  raised: no kept finding **and no new comment of the person's own** (added to the spec's rule). A changed inspection after a publish
  is the next round; finding decisions and seen marks then start over (round 2 may reuse F1). Footer text and button label come from
  `publishState`. An empty Comment review is not offered.
- **"Since round N"**: `viewBanner(diff, n, {unit: "round"})`; anchor/verdict/file-group changes mark a view changed ("anchors or verdicts changed").
- Moves are labelled arrows (no `moved` class), per the lead.

## Inspections: publishing, the pure half

What exists: `core/publish.js` (the confirm model and the publish step machine), `core/github.js` (GraphQL documents, gh
invocations as data, readers for gh results, failures in words), `core/published-record.js` (`.published.md` and the
`.publishing` marker). Tests: `test/publish.test.mjs`, `test/github.test.mjs`, `test/published-record.test.mjs`; gh answers in
`test/fixtures/publish/`. Nothing runs a process: the tab loops `step = nextStep(run)`, executes it, `run = advance(run, outcome)`.

- **Programs**: `preparePublish` (read-only: `gh repo view`, the context query, the leftover marker's review, all thread pages in
  round 2) → `confirmModel` → `startPublish` (review, resolve-only or recover). Step kinds: `gh` (`args`, `input` written as JSON to
  `inputPath`, deleted afterwards), `write`, `remove`. Outcomes: `{code, stdout, stderr}`, `{spawnError}`, `{timedOut}`, `{ok}`/`{error}`.
- **Commit**: the header line may carry `commit <sha>` (parsed into `inspection.commit`). Same as the head: post there. A full sha
  that differs: post on it with a warning (spike). An abbreviated one that differs blocks ("run /inspect again"); none: current head
  with a warning. **The guide should tell the agent to write `commit <headRefOid>` in the header** (not done: docs are another scope).
- **Leftovers**: the marker is JSON with the review id *and the planned comments*. Pending review = marker id: deleted as the first
  step of the publish (prepare stays read-only). Pending review not ours: blocked, never touched. Marker without pending whose review
  was submitted: outcome `recover` (read back, record, nothing posted twice). Start timing out: the pending review found right after
  is adopted (none existed when the confirm opened).
- **Submit failure of any kind** re-reads the review state before rolling back; unreadable: `submit-unknown`, marker kept.
- **Ranges** go out on their last line (single-line, as the spike advises); the confirm says "line 42 (of lines 40-42)".
  A file-level symbol comment gets "About `symbol`:" in front unless the text names it already; the confirm shows the posted text.
- **Resolves**: rows for fixed-as-stated, accepted and let-go threads; ticked only where `viewerCanResolve` and the viewer started the
  thread; already resolved, started by others, unknown or refused rows are disabled with a reason. Resolves run after the submit;
  failures leave the review published (`result.unresolved`). Follow-ups where GitHub refuses a reply, or without a thread id, block.
- **Request changes with no comment, reply or summary** disables the button ("Say what to change"), pending manual test M9.
- **The published record is cumulative**, rewritten each round: earlier entries kept, threads listed under Published but missing
  (started on github.com) added with `source: github`, new comments `C<n+1>`, replies `R<n>` with `reply-to`, `resolved: round N`.
  Comment entries put `thread, anchor, object` first so the inspection's Published parser reads them as is.
- **Threads are matched** after submit on review id + path + text, then path + line; else the id the add call returned (M5 open).
- `result.session` holds what `recordPublish` takes (verdict, findings, counts, url); the tab adds the hash.
- Open: retrying unresolved threads after `recordPublish` (it clears `threads`); GitHub's exact "line not in the diff" message
  (classified by keywords); whether AI comments should be labelled as such on GitHub.

## Inspections, step 3: the guide (AGENTS.md, reference, examples, /inspect skill)

What exists: an "Inspections" part at the end of `mods/architect/AGENTS.md` (loop for rounds 1 and 2, can/can't, preferences, reading
the code, file format, anchors, triage, views, recommendations, check table), plus small edits at its top (project preferences file,
`--inspect <pr>`, inspection rows in the files table). Reference pages `module-map.md`, `events.md`, `plan-vs-actual.md`,
`review-vs-actual.md`, and an "In an inspection" section in `how-it-flows.md`. Examples `examples/inspect-rate-limiter/` (PR #214, small,
Plan vs actual against the `rate-limit-gateway` plan, step 1 of 3), `examples/inspect-payments-split/` (PR #1342, 40 files: overview, one
detail view, Events, set-aside box, moves) and `examples/inspect-mute-channels/` (PR #88, round 2, Review vs actual, a thread written on
GitHub directly). Their diffs are real `git diff -M main...feature` output of small throwaway repos, so counts and line anchors are
true; all three pass `architect check` with no problems, and every PNG was rendered and looked at (labels re-routed until nothing
overlapped). The `/inspect` skill is `mods/architect/skill/inspect/SKILL.md`; `architect setup` installs both skills (a `SKILLS` map and
`installSkill` in `bin/architect.mjs`), `uninstall.sh` removes both, and both leave a same-named skill that isn't ours alone (marker:
the text "architect guide"). Tests: `test/install.test.mjs` covers `/inspect`; `test/vocabulary.test.mjs` keeps guide, reference and
examples in step with the code (verdicts, anchor levels, triage answers, sections, list lines, the `commit` header, reference pages
that exist, each example checked with no problems and pinned to a full sha).

### Decisions taken

- **Detail views are kind `Module map › <module>`**; the guide says the tab nests them under the overview by that kind (the UI must do so).
- **Counts**: `+a −r` includes tests (numstat); the status counts (`9 new · 5 changed`) count non-test files.
- **Set-aside box** is a plain shape with `{style.stroke-dash: 4}` (allowed by the lint) and `- aside <id>: <globs>`.
- **Module anchor** = the file that defines the module when the PR changes it, else its central changed class; never a test,
  generated or only-moved file.
- **Header** carries `commit <full headRefOid>` (the full sha, so a moved head posts on the inspected version instead of blocking).
  The skeleton's header now shows a `commit <full sha: …>` placeholder.
- **Round 2** edits the same file: `round 2`, new commit, Review vs actual as V1, `## Published`. From the cumulative
  `.published.md` the agent carries over only `thread`, `anchor`, `object` and the quote: the record's other fields (`round`, `author`,
  `placement`, `url`, `reply-to`…) are not Published fields in `core/inspection.js`, and an unknown `- key:` line ends the field
  block there (everything after it becomes note text). `R…` entries (follow-up replies) are not judged on their own.
- **Reading the code** is left to the agent and preferences; the guide forbids switching the branch of a worktree the person works
  in without asking and suggests a separate worktree as the default.
- **Palette entry "Architect: open inspection" not added**: `main.js` has no inspection support yet; left to the UI agent.

### Open

- `diffViews` matches views by position, so putting Review vs actual first in round 2 (as the spec and guide say) marks every later
  view "changed since round 1". Matching inspection views by kind and title would fix it (core/diff.js, not in this scope).
- The published record's header comment says entries "use the same fields as the inspection's Published"; they don't (see above).
  Either the parser accepts and ignores those keys, or the comment changes.

## Inspections: views matched between rounds, Published entries copied from the record

- `diffInspections` matches views by identity (`matchViewsByIdentity` in core/diff.js), in this order: same kind and title;
  then, per kind, a lone view on each side (inspection titles are claims and get reworded); then views of one kind that share
  the most objects (compiled ids when there are hits, else the shapes and edge ends in the d2 plus the list lines; at least 30%
  overlap). Anything left is new or removed. Round 2 putting "Review vs actual" first no longer marks the other views changed.
- Entries keep the round-2 view id; `beforeId` is added when the matched round-1 view had another id, and hits are looked
  up under each side's own id. Removed entries keep their round-1 id and come last, so `views.find(v => v.id === …)` still
  returns the live view first.
- A reordered view is not a change and gets no label: moves are not shown in the inspection diff.
- `diffViews` takes an optional `match`; without it (plans) matching is by position, exactly as before (tested).
- "## Published" entries accept the record's own fields (`round`, `author`, `placement`, `source`, `url`, `reply-to`,
  `resolved`) as fields, kept on `entry.record`, so a `C…` entry copied verbatim from `.published.md` keeps its quote and
  no note text. The field-line pattern now allows hyphens (`reply-to`). The guide (AGENTS.md, review-vs-actual.md) says:
  copy each `C…` entry as it is, then add `verdict`, `reply` and `actual` above the quote.
- Not done: fields written below the quote still become note text (lint then warns "no verdict", which points the agent at it).

## Inspections, steps 4 and 5: the Inspection tab and publishing

What exists: one tab that adapts to its document. `main.js` picks the face by file name (`inspect-<n>.md` → Inspection tab, else
Plan tab); either tab hands itself to the other (`Architect.adopt`) when `documentType` of the content says otherwise.
`mod.json` adds "Architect: open inspection" (`tab.new` with props `{open: "inspection"}`), which lists the `.architect/inspect-<n>.md`
of the space's folders (opens the only one, else a picker with PR number and title).

UI modules: `ui/inspection-tab.js` (controller; `extends PlanTab`, so loading, d2/rsvg, zoom, watching are the Plan tab's own code),
`ui/inspection-layout.js` (rail, footer with split publish button, verdict menu, publish notice, empty screens), `ui/findings.js`
(right column), `ui/confirm-publish.js` (the confirm dialog), `ui/publisher.js` (step-machine executor with injected io, the publish
gate, `confirmWith`), `ui/fake-gh.js` (debug-only fake gh). Shared: `layout.js renderFrame` (both tabs), `diagram.js` (new optional
hooks `objectBadgesFor`, `verdictTagsFor`, `clickObject`), `comment.js` (landing block in inspection mode, finding editor), `bus.js`
(`stash/unstash` for the confirm). New pure core: `core/inspection-view.js` (view tree, triage words, badges, findings column and
n/p order, view for an object, landing options with diff lines, files by module, PR size). Tests: `test/inspection-view.test.mjs`,
`test/publisher.test.mjs` (fake exec: success, submit failure with rollback, gh missing, timeout, double publish). 446 tests pass.

### Decisions taken

- **Click on an object selects it and opens the comment popup**, as in the Plan tab. While selected, the right column shows only that
  object's findings and comments ("Showing alarm · Show all"); Esc clears. Selecting a finding switches to the view that holds its
  object (current view first; anchors decide before d2 has compiled) and outlines it.
- **Badges** (top-left corner of an object) count findings still in play (undecided or kept); yellow while any is undecided, accent once
  all are kept. Dismissed and published findings drop out. Verdict tags (✓ ~ ✗ + ?) on claim-vs-actual views are drawn already.
- **Drift findings are listed now** ("Drift from the plan", same card with the verdict in place of the triage chips): they were counted
  in the footer's "to decide", and a count the column can't show breaks "counts always tell the truth". The next agent can restyle them.
- **Keep and Dismiss toggle** (a second click goes back to undecided); the pressed state keeps the same size, so nothing jumps.
  Edit opens the comment popup in finding mode ("Save and keep", "Use the agent's text").
- **Keys**: n/p step through visible findings (stop at the ends, no wrap), y keep, x dismiss (both then move to the next), e/Enter edit,
  c comment on the selected object (or the view), Esc clears. j/k/[ ]/arrows, = - 0 as before. Hints at the bottom of the column.
- **Comment popup**: "Comment on <object>", the text box, then "Lands on <path> <where>" with up to four lines of that place from the
  stored diff (added green, removed red). With more files in the module the row opens a list ("proposed" first); only a picked place is
  stored (`placement`), so the proposed one keeps following the agent's anchors. No stored diff: one plain line instead.
- **Files by module** show for any view with `- files`/`- aside` lines (built from those lines only, not anchors), plus "Not in any
  module" so nothing is hidden; "Mark seen" collapses a group and is saved in the draft.
- **Verdict**: in the split button's menu (Approve, Comment, Request changes with a line each, "default" tag) and again in the
  confirm. Choosing the default stores null, so the default keeps following round-2 rules.
- **Publish**: the footer button runs `preparePublish` (read-only gh) with its progress in the button and a strip above the footer, then
  opens the confirm. The dialog computes `confirmModel` itself from the stashed inputs as the verdict, summary or ticks change; the tab
  recomputes it before posting. Twice is impossible: one-use confirm token + `PublishGate` + the disabled button. Success: notice strip
  with "View the review", toast, `recordPublish`, snapshot `snapshots/round<n>.md` for "since round" diffs. Failures: the words from
  `github.js` in the strip (with its command and "Try again") and a toast.
- **Worktree files** (marker, published record) are written through a temp file in the data folder and `cp`, removed with `rm -f`,
  like the Plan tab's review.md. gh request JSON goes to `data/architect/<key>/gh/`.
- **Test hooks** (props `debug: true`): `herdr-app do architect.debug` applies `data/architect/debug.json` (view, finding, object, keep,
  dismiss, edit, comment, seen, notReal, verdictMenu, notice, reset, openComment, openFinding, publish, confirm). `simulate: "fake-gh"`
  (+ `fail: "<step>"` or `"signed-out"`, `own: true`) publishes against a fake gh and writes the record under the data folder.

### How it was verified

`herdr-app check` passes (via `scripts/sync.sh`). Tabs opened with `herdr-app do tab.new` on copies of the three examples in a scratch
folder (debug + fake gh), driven by debug.json and captured with `herdr-app shot`: round 1 with a kept finding, a selected finding
(outline, expanded card), a comment pin, badges; the comment popup with landing lines; the verdict menu; the confirm (2 comments,
verdicts); success strip and toast; the signed-out failure; the large example (nested "› payments" view, set-aside box). The Plan tab on
the csv-export fixture looks as before. The palette's empty screen. Tabs were closed afterwards. Nothing was posted to GitHub.

### Open

- Round 2 in the right column (Published cards, Follow up / Accept / Let it go) is the next agent's; the confirm already renders replies
  and resolve rows with ticks from `confirmModel`.
- Badges are drawn as soon as d2 compiled; on a big view they can show for a moment before the picture appears.
- Not exercised with real input: clicks, keys, typing in the popup and confirm, the outside click that closes the verdict menu.
- The confirm's height is estimated from its row count; a very long list scrolls inside it.

## Inspections, steps 6 and 7: Plan vs actual, Review vs actual and round 2

What exists: the right column adapts to the view (`InspectionTab.columnKind`): a Plan vs actual view shows **Drift**
(`ui/drift.js`), a Review vs actual view in round 2 shows **Published in round N** with the findings on new code under it
(`ui/published.js`), every other view the findings (`ui/findings.js`, now the dispatcher). Shared pieces in `ui/cards.js`
(toggles, tick boxes, verdict pills and tally, group headers, the calm "Round N published" card, "elsewhere" rows, key hints).
New pure core `core/claims.js` (`driftColumn`, `planReference`, `planApproval`, `verdictTally`, `publishedColumn`,
`publishedObject`, `publishedAuthor`, `commitsSince`, `shortDate`). Tests: `test/claims.test.mjs`, `test/round2.test.mjs`,
`test/fake-gh.test.mjs`; 476 pass. The Plan tab is unchanged (its legend gains nothing; `touchedIds`/`pickAgent` lost unused params).

### Decisions taken

- **Two new list lines on a Plan vs actual view** (parser, lint, AGENTS.md and reference/plan-vs-actual.md):
  `- plan: "<title>" v3, approved 2026-12-12, steps 2 and 3` (the Drift header) and `- decision D1 <question>: honoured|not honoured[, note]`.
  Without a plan line the header is read from the inspection's header lines that mention the plan (the existing examples say
  "v3, steps 1 to 3"), and the approval date from the Plan tab's own `state.json` of `.architect/plan.md` when that version was approved.
  Lint: a decision line that is neither is an error; plan/decision lines on other views warn.
- **Drift cards**: one per judged object with a non-✓ verdict, carrying the drift finding about that object when there is one.
  Actions **Comment** (keeps the finding; pressed reads "Will comment") / Edit / **Dismiss**. A verdict without a finding offers
  "Comment", which opens the person's own comment popup on that object. Drift findings without a verdict line still show.
- **Verdict tags** stay symbols; in Plan vs actual a **missing** part also gets a dashed outline and an **unplanned** one a 3 px border,
  both drawn by the tab (no author styling). The legend under the diagram names the four verdicts of the view's kind.
- **Published comment → object**: `publishedObject` uses `object`, else the view's anchor on the same file (preferring the object, or
  a part of it, that carries the comment's verdict), else the only object with that verdict. Selecting a card switches to Review vs
  actual and outlines it.
- **Actions per verdict**: Follow up on every comment with a thread; **Accept** for fixed differently, **Let it go** for not fixed,
  disputed and unjudged; fixed as stated has a pre-ticked "Resolve the thread when you publish". Keys: n/p step through the column,
  f follow up, a accept/let go (then next), r resolve tick; y/x/e keep working for findings. The follow-up is written in the comment
  popup (mode "follow-up") with what was asked and the reply above the buttons.
- **"Can't resolve" reasons** (`resolveRefusal` in core/publish.js, shared with the confirm): before GitHub was asked only a missing
  thread id counts; after a Publish press the threads read are kept (`knownThreads`) and cards say why. The footer does not count
  refused threads (`publishState(…, {refused})`), so it matches the confirm.
- **After a publish** (`recordPublish` + `session.threadsSent`): sent follow-ups read "Follow-up sent", resolved threads "Resolved on
  GitHub" for the rest of the round; other thread decisions (accepted but refused, unticked) stay; resolves that failed stay ticked and
  the button reads **"Resolve N threads"** (a resolve-only run, no second review). A second publish in one round keeps the earlier
  published findings marked published (it used to forget them). Once a round is published the default verdict is Comment, so Approve
  is never offered twice.
- **Round number**: an inspection opened for the first time with `round 2` in its header is round 2 (`adoptRound`), so the published
  card and the button name the right round.
- **Round transition**: when the file changes after a publish (`bumpRound`, which now also clears thread decisions and the verdict),
  `enterRound` clears every selection, closes the tab's dialogs and popups, lands on Review vs actual and shows the strip
  "Round 2 is here". A view that is new this round gets its banner but no per-object "new" tags (they only repeated it).
- **Calm published state**: the column's top card "Round N published" (verdict, what went out, when, View on GitHub, and what's next:
  ask the agent to run /inspect again; the tab follows on its own). It stays until the next round.
- **The tab closes its own overlays** (comment popups, the confirm) when it closes or a new round arrives (`InspectionTab.overlay`).
- **Fake gh can't reach a real user**: `fakeGhWanted(props, debug)` needs `props.debug === true` (the boolean) *and*
  `simulate: "fake-gh"`; `architect open` (`core/open.js openProps`) and both palette entries never pass `debug`, which
  `test/fake-gh.test.mjs` checks. In test mode the footer shows "Test mode: fake GitHub" and the record goes to the data folder.
  The fake answers round 2's thread reads from the inspection's Published entries (`others` marks threads someone else started).
- **Cleanup**: unused imports/params reported by `tsc --noUnusedLocals --noUnusedParameters` over ui/*.js, core/inspection-view.js,
  core/diff.js (`score`) and core/claims.js are gone; positional ones are `_`-prefixed. No behaviour change (tests unchanged).

### How it was verified

`npm test` (476 pass), `herdr-app check` via scripts/sync.sh, tabs opened with `herdr-app do tab.new` on scratch copies (debug +
fake gh), driven by debug.json and captured with `herdr-app shot`, then closed (`tab.close --id`) with the person's tab selected
again: Plan vs actual (drift column, dashed/heavy outlines, tags, legend, a selected and a kept drift item); round 2 (published
column, follow-up, let go, accept, the confirm with a disabled "Started by maria" row, the published state); round 1 → publish →
the agent's rewrite → round 2 on its own; the follow-up popup. Nothing was posted to GitHub.

### Open

- Moves are labelled arrows; how the agent gets the code is left to it; threads the person started on GitHub are listed by the agent
  under Published (shown as "yours · on GitHub"). Entries copied from a record written without a previous record are marked
  "on GitHub" too (the record says `source: github` for them).
- Not exercised with real input: clicks, the f/a/r keys, typing a follow-up. Light theme not looked at.
- The "can't resolve" reasons appear only after the first Publish press (no network before it, by design).

## Release 0.3.0: user docs and the spec brought up to date

What exists: README "Inspect a pull request" (loop, round 2, keys, an excerpt of `examples/inspect-rate-limiter`, per-project
preferences and naming a reviewer), inspection rows in the CLI table, "Where your files are" and Troubleshooting, and the network
paragraph replaced. `docs/install.md` (gh as a requirement for inspections, both skills, an inspection in "Check that it works",
three new troubleshooting entries), CONTRIBUTING (folders, fake gh), CHANGELOG 0.3.0, `package.json` 0.3.0 (the only place the
version lives, as for 0.1.1). SPEC-INSPECT.md: status line, the build's decisions folded in, the spike table now says what is verified.

- **RECIPE.md touched too** (outside the listed scope): it promised "doesn't use the network", named one skill and one palette entry.
  Only those lines changed.
- **No screenshot of the Inspection tab**: an HTML comment in the README marks where `docs/inspection.png` goes.
- The README excerpt is cut from the example at line boundaries (the second header line at its first sentence, the views after the
  module map, some anchors); every kept line is verbatim, and the excerpt alone passes `architect check` with 0 errors.
- Every command in the README and install guide was run: `init --inspect`, `check`/`render`/`open --dry-run` with `--inspect`, the
  install guide's copy of `inspect-rate-limiter`, and `--help`. Troubleshooting rows quote the titles in `core/github.js`.

## Inspections: fixes after two reviews (publish safety and UX)

What exists now: the eight publish-safety rules (S1–S8) and the eight UX fixes (U1–U8) of the two reviews, each with a test named
after its guarantee (`test/publish.test.mjs` "publish safety", `test/publisher.test.mjs`, `test/inspection-session.test.mjs`,
`test/inspection.test.mjs`, `test/claims.test.mjs`, `test/vocabulary.test.mjs`). 498 tests pass. Every claim was checked in the
code first; all were right.

### Decisions taken

- **S1**: `postedBody(text, placement, {author})` prefixes "About `X`:" for AI findings only. Planned comments carry a `note`
  ("Lands on the file: the declaration of X is not in the diff"), shown in the confirm with a warning icon; the comment popup
  says the same (wrapped, no longer truncated).
- **S2**: the confirm shows every comment and reply in full, line by line. Texts over ~10 lines fold to 8 (`foldText` in
  core/publish.js) with "Show all · 6 more lines", one click. The dialog's height now follows the folded text.
- **S3**: `confirmModel` returns a `fingerprint` (outcome, verdict, summary, commit, cleanup, every comment's key/body/place,
  replies, ticked resolves). The dialog posts the fingerprint of what it last drew; the tab posts only if `stillAsConfirmed`
  (ui/publisher.js) agrees, else shows the strip "The inspection changed" and reopens the confirm keeping verdict, summary and
  ticks. `confirm-cancel` now carries its token, so a replaced dialog closing late can't cancel the new one (found while testing).
- **S4**: the step machine got a `session` step (`save-session`, executed by `io.saveSession`, which applies `recordPublish`):
  order is write-record → save-session → remove-marker, and the marker is removed only when both saves worked. The toast then says
  "The review is on GitHub, but couldn't save …". A leftover marker turns the footer button into "Record the last publish"
  (`publishState(…, {leftover})`). `nextPublishedRecord` ignores a review it already holds (same round and url), and the confirm
  drops comments and replies the record already holds for the current round, with a warning.
- **S5**: CONTEXT_QUERY reads the pending review's comments; `onlyMarkersComments` allows the cleanup only when every comment is one
  the marker recorded (and all were read); otherwise the "pending-review" blocker.
- **S6/S8**: `startedByThisRun`: a pending review is adopted (timeout) or deleted (other start error, new step `check-started`) only
  when empty and created after the run started, allowing two minutes of clock difference. A failed marker write rolls the
  review back with the new failure "Couldn't start publishing safely".
- **S7**: `documentType`: Steps or Decisions always mean a plan; the PR title rule applies otherwise. `sessionKind` keeps the two
  session kinds apart in both parsers, and the Inspection tab now keeps its draft in `inspection.json` (it picks up an earlier
  build's `state.json` once, only when that is an inspection's), so a plan's `state.json` is never read or overwritten.
- **U1**: `recordPublish` keeps the person's finding decisions (and comments written while the publish ran, `commentIds`);
  `toDecide` (publishState, findingsColumn) is 0 once the round is published; y/x on a published finding do nothing (no advance).
- **U6**: `findingDecision` marks the agent's not-real default `byAgent`; counts have `dismissed` (the person's) and `notReal`.
- **U5**: `pictureReady`: badges and verdict tags wait for the PNG (or the SVG when there is no rsvg or rasterising failed).
- **U7**: `readThreadsQuietly` runs the read-only prepare once per round when round 2 opens (no progress, errors swallowed).
- **U3**: `matchingFinding` (core/claims.js) pairs a verdict with the drift finding on its object whose verdict and note match best.
  The example's F2 is on the edge and its Plan vs actual has a `- plan:` line (`v2, approved 2026-12-12` are example values).
- **Robustness found while testing**: `saveSession` is serialised (two concurrent compare-and-swap writes made the second throw,
  which stopped the tab's message loop and left it "confirming"), and the Plan tab's inbox loop survives a failing message. Plan
  tab behaviour is otherwise unchanged.
- Button hint: `button(…, {hint: "⌘↵"})` in ui/style.js; Enter in the confirm's summary does nothing.
- Debug hooks: `confirm: {stale: true}` (S3), `closeOverlays`, `probe` (writes the tab's phase/token/notice to `probe.json`).

### How it was verified

`npm test`, `tsc --noUnusedLocals --noUnusedParameters` over core/ui/main/bin (no unused declarations), `herdr-app check` via
scripts/sync.sh. Tabs opened with `herdr-app do tab.new` on scratch copies (debug + fake gh), driven by debug.json, captured with
`herdr-app shot`, then closed and the person's tab reselected: footer "1 mine · 2 AI kept · 1 not real"; the confirm with a
14-line comment folded and the ⌘↵ hint; the stale confirm refused and reopened; publish with a dismissal kept afterwards and no
"to decide" pill; round 2 with "Started by maria" on a let-go card before any Publish press; Plan vs actual of the rate-limiter
example with each drift once; the Plan tab on csv-export. Nothing was posted to GitHub.

### Open

- Not exercised with real input: Enter/⌘↵ in the confirm, "Show all" clicks, real gh. MANUAL-TEST.md I27–I33 and
  "Before the first real publish" (M1–M12, M3b, S3) list what a person must check.
- The record-write and draft-save failure paths are covered by tests only.

## Inspections: publish guarantees after the verifier's break script

What exists now: every item the break script showed (G1, G3, G4, G5, G8 and three regressions) is fixed in core with a test
named after its guarantee (`test/publish.test.mjs` "publish guarantees after the verifier's break script",
`test/publish-faults.test.mjs`), plus a small simulated GitHub (`test/publish-sim.mjs`) that plays whole publishes the way
the tab does. 519 tests pass; `herdr-app check mods/architect` passes. Every claim was checked in the code first; all were right.

### Decisions taken

- **The marker is the lock.** Runs start with `read-lock` (a new `read` step kind, executed by `io.readFile`) and `claim`
  (the marker with `runId` and `at`, keeping the earlier marker's content). Every gh step of a claimed run carries a `lease`
  (the marker with a fresh `at`) that the executor writes before the call. Fresh = other run id and `at` less than
  `PUBLISH_LEASE_MS` (3 min, three times the gh timeout) ago. Fresh refuses in prepare (no gh call) and in `read-lock`;
  a marker different from the one the confirm saw refuses with "publish-changed". Failed runs `release` (drop the run id;
  remove a marker naming no review), and so does a successful run whose marker can't be removed, so the person is never
  locked out by their own tab. Resolve-only runs read the lock but don't claim. Trade-off taken: right after a crash,
  Publish waits up to 3 minutes, and says so.
- **G4**: `marker-review` must be positively read: a state, or `NOT_FOUND` (`saysNodeIsGone`, recorded as state `GONE`).
  Anything else fails with "marker-unread" (actionable kinds like signed-out keep their own message); `confirmModel` also
  blocks on a marker with an unread review.
- **G5**: `check-cleanup` and `check-rollback` re-read the pending review (CONTEXT_QUERY) right before `cleanup`/`rollback`.
  `leftoverOfMarker` also accepts an empty pending review newer than a dead run's marker (a run killed between `start`
  and `write-marker`). This run's own review is kept when it holds a comment the run didn't add (new failure "rollback-left").
- **G1**: `upsertComment`, `editFinding` and `followUp` keep text as typed; `postedBody` trims AI text only; an edited
  finding's body has no prefix; the summary keeps its whitespace. The confirm and `foldText` show text untrimmed at the start
  of the first line. Plan reviews are unchanged (review.js still quotes trimmed text).
- **G3**: `confirmBaseFrom(texts, prepared)` (ui/publisher.js) builds the confirm's inputs from the files; the tab reads the
  inspection, diff, record and saved draft before comparing fingerprints and runs on that base.
- **Regressions**: "rollback-failed" says "the next publish removes it" only when the marker was written, else gives the
  github.com steps and link. Worktree writes are cp to `<path>.part` + `mv`. The record ends with
  `<!-- end of the published record -->`; `publishedRecordIsComplete` accepts that or an exact legacy round-trip; a damaged
  one blocks the confirm and the machine ("record-damaged"), and the tab keeps a `.bak`. Kept findings and comments the
  record already holds are marked published once (`markAlreadyPosted`) when the confirm opens, with a strip.
- ui/fake-gh.js answers `check-cleanup`/`check-rollback` so the debug route's failure paths still read naturally.

### How it was verified

The fault table: for both "round 1" and "after a crash left a pending review", every step of the run is killed, or its gh
call fails before or after GitHub applied it (502, timeout), or its file write fails; then Publish is pressed until nothing is
left. After every press no body is on a submitted review twice; at the end each is there exactly once, with no pending review
and no marker. Mutating the marker-review tolerance or the lock check makes the tests fail. The verifier's break.mjs predates
the `readFile` io and the lock step, so its checks were moved into the suite instead of being rerun as is.

### Open

- Not run against real GitHub or in a live tab: the lock between two tabs, the atomic `mv` in the worktree and the `.bak`
  (MANUAL-TEST.md G1, G5, G8 and the updated M3).
- GitHub's exact error for deleting a submitted review is assumed, not observed (the run fails safely either way).
- A two-tab race within the few milliseconds between `read-lock` and `claim` is not excluded (no atomic create in the io).

## Inspections: after the first run on real GitHub

- **Publish hung after the confirm.** I/O belongs to the view whose turn starts it, and Herdr cancels it when that view closes. A dialog's
  `post()` woke the tab in the dialog's turn. `owner` can't name another view, so the tab now empties its inbox from its own
  `cx.timer.every` (test/tabs.test.mjs). The debug hook posts from the tab itself, which is why earlier checks missed it. v0.1.1 has the same hang.
- **Refused comments were lost.** `readAliased` counts a payload without its thread or comment as failed (`refusedSilently`), so the review rolls back.
- **Two tabs:** the record is read on every load, or the second tab kept offering what the first had posted.
- **⌘↵** inserts a line break before `submit` fires; core/typing.js takes it out. A click on a box finds its object on the press.
- The confirm's height counts the own-PR note and the resolve heading, so the summary is in view.

## Inspections on another machine

- `ui/worktree.js` holds every file and `gh` call of an inspection's worktree, here or on the tab's machine. Drafts, snapshots and
  renders stay on the person's computer, under the key that includes the machine.
- **gh runs on that machine**, in the worktree: only there can it resolve the repository, and the agent already uses its login.
- **A lost connection is "no answer"**, never "gh missing": GitHub may have applied the call, so the run checks or keeps its marker.
  A file that can't be read is an error, not a missing file, or a marker could be overlooked.
- Texts go over in chunks (Linux takes 128 KB per argument), into a `.part` file that is renamed. Requests go in a `mktemp -d` folder.
- The poll compares all four files, as a diff or record can change alone.
- Tested with stand-ins for Herdr's modules (test/remote-inspection.test.mjs). **Open:** not run over a real SSH connection (MANUAL-TEST.md I31).
