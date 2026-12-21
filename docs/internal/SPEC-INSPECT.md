# herdr-architect: inspection spec

Design for reviewing pull requests in the same mod. It extends `SPEC.md`, which stays authoritative for everything a plan and an inspection share (rendering, hit regions, the comment popup, sessions, conventions). Where the two disagree about shared behaviour, stop and report instead of guessing.

Status: agreed in a brainstorm on 2026-12-21. Nothing is built. The GitHub calls in "Publishing" are unverified and need a spike first (see "To verify by spike").

## Product

`/inspect <pr>` turns a pull request into diagrams. The agent draws what the PR does to the architecture, runs a reviewer to find problems and triages what it finds. The person skims the views, comments on modules, files and classes, keeps or dismisses the agent's findings, and one button publishes everything as a single GitHub review. Running `/inspect` again after the author pushed shows whether each published comment was really fixed.

The naming follows the metaphor: the architect draws the plan, then inspects what was built.

It serves two passes that happen in one place:

- **The person's pass**: structure. Naming of packages and files, what goes in which module, use of events. These comments are about a thing (a module, a file, a class), rarely about a line.
- **The agent's pass**: bugs and correctness, by a reviewer skill the project chooses.

## Philosophy

The same as for plans: the mod fixes a small vocabulary, and the agent and the person decide the rest. Nothing in the mod knows about a specific project, language or reviewer.

| Fixed by the mod | Decided by the agent and the person |
|---|---|
| Anchor levels: module, file, symbol, line | Which views to show, and how many |
| Finding fields: real, unfixed, fix | What counts as a module |
| Statuses: new, changed, removed | What is set aside (generated code, migrations, renames) and how |
| Verdicts (see "Verdicts") | Which reviewer skill finds the problems |
| Placement rules and publishing | Whether to add Plan vs actual, Events or an invented view |

Guidance reaches the agent in three layers, as it does for plans:

- `mods/architect/AGENTS.md` gets an inspection section with strong recommendations.
- `mods/architect/reference/` gets one page per recommended view: `module-map.md`, `events.md`, `plan-vs-actual.md`, `review-vs-actual.md`. The existing `how-it-flows.md` is reused.
- `mods/architect/examples/` gets two or three full inspections, one of them a large PR.

Preferences are prose, not a config schema. The agent reads the global `~/.config/herdr-app/data/architect/AGENTS.local.md` and then, new, a per-project `<worktree>/.architect/AGENTS.local.md`, which wins where they differ. "Use the review-pr skill to find problems" and "modules are the Spring Modulith modules" are lines the person writes there. Architect never writes either file.

With no reviewer named, the agent uses whatever review ability it has and says so in the inspection's opening line.

## The loop

Round 1:

1. `/inspect 412`: the agent fetches the PR and reads the diff.
2. It writes the views. A module map first, then what the PR needs: Events, How it flows, Plan vs actual when an approved plan exists.
3. It runs the reviewer named in the preferences.
4. It triages every finding: is it real, what happens when it is not fixed, roughly how many lines the fix takes.
5. It writes `.architect/inspect-412.md`, runs `architect check`, renders and looks at the PNGs, runs `architect open`, then stops.
6. The person skims, comments, and keeps, edits or dismisses findings.
7. **Publish review** asks for confirmation and posts one GitHub review.

Round 2, after the author pushed:

8. `/inspect 412` again. The agent reads what was published, the author's replies and the new commits, and adds a Review vs actual view with a verdict per published comment. New code gets findings like in round 1.
9. The person follows up, accepts or lets go, and publishes round 2.

## The inspection file

`<worktree>/.architect/inspect-<pr>.md`. Several can exist next to each other and next to `plan.md`.

``````markdown
# PR #412: Add status moments

> Base: main · Head: feature/status-moments · 14 files · round 1

## Views
### Module map: Status logic moves into alarm
<optional prose>
```d2
alarm: alarm {
  moment: StatusMoment {class: [service; new]}
  listener: StatusListener {class: [service; changed]}
}
```
- anchor alarm: module alarm/moment/StatusMoment.kt
- anchor alarm.moment: file alarm/moment/StatusMoment.kt
- anchor alarm.listener: symbol alarm/listener/StatusListener.kt#onStatus

## Findings
### F1: Listener drops retries
- anchor: line alarm/listener/StatusListener.kt:42
- object: alarm.listener
- real: yes, the retry branch is never reached
- unfixed: status changes are lost after one failed delivery
- fix: ~15 lines
<the comment text as it would be published>

## Published
### C1: (round 2 only, see "Review vs actual")
``````

- `Views` is required. `Findings` is optional (a PR can be clean). `Published` appears from round 2. Section order is fixed.
- Views follow the plan rules: one d2 block, a kind and a title that states a claim, classes only, no colours.
- **Anchors are not d2.** d2 would read an `anchor:` key as a child shape, so anchors are list lines after the block: `- anchor <d2 id>: <level> <path>[#symbol][:line]`. An object without an anchor can still be clicked, and its comment is placed by the agent at publish time (see "Placement").
- Stable ids: views `V1…`, findings `F1…`, published comments `C1…`, objects by d2 id.
- `real` starts with `yes`, `no` or `unsure`, then one line of evidence. `unfixed` is one sentence. `fix` is a rough line count.
- `object` ties a finding to a node so the tab can badge it. Optional.
- Counts on a module box ("14 files + 8 tests · +980 −40") are label text written by the agent.

## Anchors and placement

Every published comment lands somewhere in the diff, so every comment has a thread that can be answered and resolved. Nothing goes into the review body except an optional one-line summary.

| Level | Lands on GitHub as |
|---|---|
| module | A comment at the place the agent finds most logical, such as the file that defines the module or its central class |
| file | A file-level comment |
| symbol (class or method) | Inline on its declaration. File-level, naming the symbol, when that line is not in the diff |
| line | Inline |

The agent proposes the placement in the anchor. The person sees it in the comment popup and again in the publish confirm, and can pick another file of the module in the popup.

Placement is resolved against the diff before anything is sent. A comment that cannot go inline is downgraded to file level, never dropped.

## The Inspection tab

The same three columns and footer as the Plan tab.

```
┌ PR #412 ────────┬──────────────────────────────────┬ Findings (9) ─────────────┐
│ Add status      │ Module map · View 1 of 4         │ ▸ Real · breaks · ~15 lines│
│ moments         │ "Status logic moves into alarm"  │   Listener drops retries   │
│                 │                                  │   alarm/StatusListener     │
│ Views           │  ┌ alarm ───────────────┐        │   [Keep] [Edit] [Dismiss]  │
│ ● Module map    │  │ StatusMoment   (new) │ ②      │ ▸ Real · cosmetic · ~3     │
│ ○ Events        │  │ StatusListener (chg) │ ①      │ ▸ Not real (4)             │
│ ○ How it flows  │  └──────────┬───────────┘        ├ Mine (3) ─────────────────┤
│ ○ Plan vs actual│             │ publishes          │ module alarm: "belongs in  │
│                 │  ┌ notify ──▼───────────┐        │  element, not alarm"       │
│                 │  │ MomentHandler  (new) │        │ file StatusMoment: naming  │
├─────────────────┴──────────────────────────────────┴───────────────────────────┤
│ 3 mine · 2 AI kept · 4 dismissed            [Publish review · 5 comments ▾]    │
└────────────────────────────────────────────────────────────────────────────────┘
```

- **Left rail**: PR number and title, size, round, the views. Detail views of a module map nest under it. A dot marks views changed since the last publish.
- **Centre**: as in the Plan tab. Objects with findings carry a count badge.
- **Right column**: findings, then the person's own comments.
- **Footer**: counts, the check result, the publish button with the verdict in its menu.

### Findings

A finding card shows the three triage fields, its title, its anchor and three actions:

- **Keep**: it will be published.
- **Edit**: change the text, then keep.
- **Dismiss**: it will not be published.

Nothing is published unless kept. Findings triaged `no` start dismissed and collapse into one counted group, so the person can spot-check them. `unsure` findings sort first: they ask for the person's judgement.

### The person's comments

Click a box, an arrow or a view and type, as in the Plan tab. The comment is published exactly as written. The agent never triages, rewrites or shortens it.

```
┌ Comment on module alarm ──────────────────────────────┐
│ Belongs in element, not alarm. Status moments are     │
│ a property of the element.                            │
│                                                       │
│ Lands on  alarm/moment/StatusMoment.kt  (file)    [▾] │
│   1  package nl.hertek.alarm.moment                   │
│   2                                                   │
│   3  class StatusMoment(                              │
│                                    [Cancel] [Save ⌘↵] │
└───────────────────────────────────────────────────────┘
```

The popup names where the comment lands and shows a few lines of that place. The tab is not a code viewer: reading code line by line stays in the editor or on GitHub.

## Large pull requests

Two levels keep the existing budget of nine boxes per view. This is a recommendation in the guide, not a rule in the mod, and there is no advice about PR size.

```
 Level 1: overview                                 Level 2: Module map › alarm

 ┌ alarm ─────────────┐  ┌ element ────────┐      ┌ alarm.moment ───────────────────┐
 │ 14 files + 8 tests │  │ 9 files         │      │ StatusMoment           (new)    │
 │ +980 −40           │◀─│ +60 −410        │      │ StatusMomentRecorder   (new) ①  │
 │ 9 new · 5 changed  │  │ 6 removed       │      └────────────────┬────────────────┘
 │ ③ findings         │  └─────────────────┘                       │ publishes
 └─────────┬──────────┘   moved 6 files ▲         ┌ alarm.events ──▼────────────────┐
           │ publishes StatusMomentRecorded       │ StatusMomentRecorded   (new)    │
 ┌ notify ─▼──────────┐  ┌┄ set aside ┄┄┄┄┄┐      └─────────────────────────────────┘
 │ 6 files + 3 tests  │  ┊ 15 files        ┊      ┌ alarm.listener ─────────────────┐
 │ ① finding          │  ┊ generated,      ┊      │ StatusListener         (chg) ②  │
 └────────────────────┘  ┊ migrations      ┊      │ + 5 moved from element          │
                         └┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┘      └─────────────────────────────────┘
```

- A module box shows counts, not files.
- **Tests are a second count on the module box** ("14 files + 8 tests"), so they stay next to what they test. The agent may choose otherwise.
- Moves between modules get their own arrow.
- Noise (generated code, migrations, pure renames) goes into a counted "set aside" box. Its files are still listed in the right column, so nothing is hidden.
- Files that moved without changing collapse into one line.
- Only modules that need it get a detail view.
- In the overview the right column lists the files by module, and the person can mark a module as seen. Seen marks are saved with the draft.
- A click on a module box is a module comment. A click on a class in a detail view is a file or symbol comment.

## Verdicts

Plan vs actual and Review vs actual are the same kind of view: a claim, checked against the code. They share four verdicts, drawn by the tab as a tag on the object (like the "since v1" tags), not as d2 classes.

| Symbol | Plan vs actual | Review vs actual |
|---|---|---|
| ✓ | as planned | fixed as stated |
| ~ | built differently | fixed differently |
| ✗ | missing | not fixed |
| + / ? | unplanned | disputed |

Verdicts on objects are list lines after the d2 block: `- verdict <d2 id>: <verdict>`.

## Plan vs actual

A view the agent may add when the PR was built from an approved architect plan.

```
┌───────────────────────────────────────────────┬ Drift (4) ──────────────┐
│ Plan vs actual · View 5 of 5                  │ Plan v3, approved 12 Dec│
│ "Built as planned, except retries and         │ This PR: steps 2 and 3  │
│  one unplanned table"                         │ ✓ 5  ~ 1  ✗ 1  + 1      │
│                                               ├─────────────────────────┤
│  ┌ alarm ──────────────────┐                  │ ✗ MISSING               │
│  │ StatusMoment         ✓  │                  │ Retry scheduler         │
│  │ ┌┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┐  │                  │ Planned in step 3,      │
│  │ ┊ Retry scheduler ✗  ┊  │                  │ not in this PR          │
│  │ └┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┘  │                  │ [Comment] [Dismiss]     │
│  └───────────┬─────────────┘                  ├─────────────────────────┤
│              │ publishes  ~                   │ + UNPLANNED             │
│  ┌━━━━━━━━━━━▼━━━━━━━━━━━━━┐                  │ status_moment_audit     │
│  ┃ status_moment_audit  +  ┃                  │ [Comment] [Dismiss]     │
│  └━━━━━━━━━━━━━━━━━━━━━━━━━┘                  ├─────────────────────────┤
│  D1 Run in a background job        ✓ honoured │ ▸ ✓ AS PLANNED (5)      │
│  D2 Keep the old endpoint          ✗ removed  │                         │
└───────────────────────────────────────────────┴─────────────────────────┘
```

- The diagram is the approved plan's own view with a verdict on each part.
- Scope follows the plan's steps. Only the steps this PR covers are judged, so a part that belongs to a later step is not missing.
- The decisions the person answered during planning are checked too.
- Drift is a draft. Each item is a finding with verdict fields in place of the triage fields, and becomes a comment only when the person keeps it.

## Review vs actual

A separate feature on the same base: was the published review really fixed as the author says?

```
┌ PR #412 · round 2 ┬─────────────────────────────────┬ Published in round 1 (5) ──┐
│ 3 commits since   │ Review vs actual · View 1 of 5  │ ✓ 2  ~ 1  ✗ 1  ? 1         │
│ your review       │ "3 of 5 comments are settled"   ├────────────────────────────┤
│                   │                                 │ ✗ NOT FIXED          yours │
│ Views             │  ┌ alarm ────────────────┐      │ module alarm               │
│ ● Review vs actual│  │ StatusMoment       ✗  │      │ "belongs in element, not   │
│ ○ Module map   ●  │  │ StatusListener     ✓  │      │  alarm"                    │
│ ○ Events       ●  │  └──────────┬────────────┘      │ Reply: "Done in a3f9c1"    │
│ ○ How it flows    │             │ publishes  ~      │ Actual: still in alarm/,   │
│                   │  ┌ notify ──▼────────────┐      │  only the class was renamed│
│                   │  │ MomentHandler      ?  │      │ [Follow up] [Let it go]    │
│                   │  └───────────────────────┘      ├────────────────────────────┤
│                   │                                 │ ▸ ✓ FIXED AS STATED (2)    │
├───────────────────┴─────────────────────────────────┴────────────────────────────┤
│ 1 follow-up · 3 threads to resolve · 1 open    [Publish round 2 · Comment ▾]     │
└──────────────────────────────────────────────────────────────────────────────────┘
```

Each entry under `## Published` carries the comment as it was posted, its thread, the author's reply, what the commits did, and the verdict:

```markdown
### C1: module alarm
- thread: <GitHub thread id>
- verdict: not fixed
- reply: Done in a3f9c1
- actual: still in alarm/, only the class was renamed
> Belongs in element, not alarm.
```

A card puts three things side by side: what was asked, what the author replied, what the code shows. Actions:

| Action | On publish |
|---|---|
| Follow up | Replies in the same thread with the person's text |
| Accept (fixed differently) or Let it go | Resolves the thread |
| Fixed as stated | Pre-ticked to resolve. The person can untick it in the confirm |

- The tab resolves only threads this person published, and only when they decided the matter is settled. Threads started by others are never touched.
- New code since round 1 is outlined with the existing "since" tags and gets findings like in round 1.

## Publishing

One press on **Publish review** opens a confirm and then posts a submitted GitHub review. There is no pending or draft step on GitHub.

```
┌ Publish review on PR #412 ────────────────────────────────┐
│ Verdict  ( ) Approve  (•) Comment  ( ) Request changes    │
│                                                           │
│ 5 comments                                                │
│  yours  alarm/moment/StatusMoment.kt       file           │
│         "Belongs in element, not alarm…"                  │
│  AI     alarm/listener/StatusListener.kt   line 42        │
│         "Retry branch is never reached…"                  │
│  + 3 more                                                 │
│                                                           │
│ This posts to GitHub right away.     [Cancel] [Publish]   │
└───────────────────────────────────────────────────────────┘
```

- The confirm lists every comment with its text and where it lands, and in round 2 the replies and the threads that will be resolved.
- **Verdict default**: Comment. In round 2 it defaults to Approve when every published comment is fixed or accepted and no new finding was kept.
- **All or nothing**: placements are checked against the diff first, and the review is posted as one unit. A failure leaves nothing half-posted on the PR and shows the error as a toast.
- **The mod publishes, not the agent.** The mod runs `gh` with the person's own login, so what the confirm shows is exactly what is posted. The agent can't approve, publish or reword a review, the same rule as for plans.
- After publishing, the tab writes `.architect/inspect-<pr>.published.md` (every comment as posted, its placement and its thread) and snapshots the inspection. Round 2 reads that file.

This ends the README's promise that architect makes no network requests. The new promise: the only network use is `gh`, and only when the person presses Publish.

## Checks

`architect check .architect/inspect-<pr>.md` recognises an inspection by its title line and sections. Everything warns or errors as advice for the agent and never blocks the person, as in `SPEC.md`.

- The plan rules for views: each d2 block compiles, the budget, labelled arrows, known classes only, a title that states a claim.
- A changed file of the PR appears in no anchor and in no set-aside group (warn).
- An anchor names a path, symbol or line that is not in the PR (error).
- A finding lacks `real`, `unfixed` or `fix`, or `real` does not start with yes, no or unsure (error).
- A finding's `object` is not in any view (error).
- A `verdict` is not one of the four of its view kind (error).
- Round 2: a published comment has no verdict (warn).

The changed-file check needs the PR's file list. The agent stores it when it writes the inspection, so `check` itself stays offline.

## CLI and skill

- `architect check`, `render` and `open` accept an inspection file and behave as for plans.
- `architect init --inspect <pr>` writes a skeleton inspection.
- `architect setup` also installs the `/inspect` skill. `/review` is usually taken, which is why the name differs.
- The palette gets "Architect: open inspection".

## Where things live

- Inspection: `<worktree>/.architect/inspect-<pr>.md`.
- What was published: `<worktree>/.architect/inspect-<pr>.published.md`, overwritten per round.
- Project preferences: `<worktree>/.architect/AGENTS.local.md`. Never written by us.
- Mod state: `~/.config/herdr-app/data/architect/<key>/` as for plans, where the key is a hash of the inspection path. `state.json` adds: kept, edited and dismissed findings, chosen placements, seen modules, the verdict choice, round, and what was published.

## Reuse

| Existing | Use |
|---|---|
| `core/render.js`, `hits.js`, `viewport.js`, `theme.js` | Unchanged |
| `core/plan.js` | Shares the line scanner and the view parser. A new `core/inspection.js` parses anchors, findings, verdicts and published comments |
| `core/lint.js` | View rules shared. Inspection rules added |
| `core/diff.js` | "Since round 1" on views and objects |
| `core/session.js` | Comments unchanged. Finding and round state added |
| `core/review.js` | A sibling `core/publish.js` builds the GitHub payload from the session. Pure: no process spawning |
| `ui/*` | Layout, diagram and comment popup shared. The right column, the footer and the confirm differ by document type |

## To verify by spike

Assumptions about GitHub that the design depends on. None are tested.

1. A review with file-level and line comments can be created and submitted as one unit. The REST review endpoint documents line comments in its `comments` array. File-level comments may need GraphQL: create a pending review, add threads with a file subject, submit, and delete the pending review when a step fails.
2. A reply to a thread and resolving a thread work through `gh api graphql`, and resolving is allowed for the review's author.
3. Which lines of a diff accept an inline comment, and how to test that offline from the diff the agent stored.
4. Thread ids are stable between rounds and can be read back with the author's replies.
5. `exec("gh", …)` from the mod uses the person's `gh` login and returns errors the tab can show.
6. A person can't approve their own PR. The confirm should hide Approve then.

## Open questions

- Whether moves need a `moved` status class next to `new`, `changed` and `removed`, or labelled arrows are enough.
- How the agent gets the PR's code: a checkout in the current worktree, a new worktree, or reading through `gh`. Left to the agent and the preferences for now.
- Round 2 for comments the person wrote on GitHub directly, outside the tab.

## Out of scope for the first version

A code or diff viewer in the tab, comments on a selected piece of text, a list of PRs waiting for review inside Herdr, asking the agent about one finding from the tab, hosts other than GitHub, advice about PR size.

## Suggested build order

1. Spike the GitHub calls above. The publishing design depends on them.
2. `core/inspection.js`, the checks and the CLI, with fixtures and tests. Runs without Herdr.
3. The guide: the AGENTS.md section, the reference pages, the examples, the `/inspect` skill.
4. The Inspection tab for round 1: views, findings, comments, placement.
5. Publishing with the confirm.
6. Plan vs actual.
7. Review vs actual and round 2 publishing.
