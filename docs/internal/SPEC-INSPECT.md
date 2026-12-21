# herdr-architect: inspection spec

Design for reviewing pull requests in the same mod. It extends `SPEC.md`, which stays authoritative for everything a plan and an inspection share (rendering, hit regions, the comment popup, sessions, conventions). Where the two disagree about shared behaviour, stop and report instead of guessing.

Status: agreed in a brainstorm on 2026-12-21, built the same day for 0.2.0. This text includes the decisions taken while building; `BUILD-NOTES.md` has the detail. The GitHub write calls follow `SPIKE-INSPECT.md` and still need its manual test (M1–M12) on a throwaway PR; see "Verified by spike".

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

1. `/inspect 412`: the agent stores the PR's diff (`gh pr diff 412 > .architect/inspect-412.diff`), notes its head commit and reads the code. How it gets the code (a new worktree, a checkout, reading through `gh`) is left to the agent and the preferences; the guide forbids switching the branch of a worktree the person works in without asking.
2. It writes the views. A module map first, then what the PR needs: Events, How it flows, Plan vs actual when an approved plan exists.
3. It runs the reviewer named in the preferences.
4. It triages every finding: is it real, what happens when it is not fixed, roughly how many lines the fix takes.
5. It writes `.architect/inspect-412.md`, runs `architect check`, renders and looks at the PNGs, runs `architect open`, then stops.
6. The person skims, comments, and keeps, edits or dismisses findings.
7. **Publish review** asks for confirmation and posts one GitHub review.

Round 2, after the author pushed:

8. `/inspect 412` again. The agent reads what was published, the author's replies and the new commits, and adds a Review vs actual view with a verdict per published comment. Threads the person started on GitHub directly, outside the tab, are listed under Published too. New code gets findings like in round 1.
9. The person follows up, accepts or lets go, and publishes round 2.

## The inspection file

`<worktree>/.architect/inspect-<pr>.md`. Several can exist next to each other and next to `plan.md`.

``````markdown
# PR #412: Add status moments

> Base: main · Head: feature/status-moments · commit <full head sha> · 14 files · round 1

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
- files alarm: alarm/**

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

- The title is `# PR #<n>: <title>`; that title, or Findings/Published, is what makes a file an inspection, unless it has a plan's own sections (Steps or Decisions): those always make it a plan, so a plan titled after its PR stays a plan.
- The header line carries `commit <sha>`: the full head sha the inspection was written for. Comments are posted on that commit.
- `Views` is required. `Findings` is optional (a PR can be clean). `Published` appears from round 2. Section order is fixed.
- Views follow the plan rules: one d2 block, a kind and a title that states a claim, classes only, no colours.
- **Anchors are not d2.** d2 would read an `anchor:` key as a child shape, so anchors are list lines after the block: `- anchor <d2 id>: <level> <path>[#symbol][:line]`. A line is `42` or `R42` (after the change) or `L42` (a removed line); a range `40-42` is posted on its last line. A `module` anchor may name a folder. An object without an anchor can still be clicked (see "Anchors and placement").
- **Other list lines after a view's block**: `- files <id>: <paths or globs>` gives an object its files, `- aside <id>: <globs>` marks the set-aside box, `- verdict <id>: …` (see "Verdicts"), and on a Plan vs actual view `- plan: "<title>" v3, approved <date>, steps 2 and 3` and `- decision D1 <question>: honoured|not honoured[, note]`.
- Stable ids: views `V1…`, findings `F1…`, published comments `C1…`, objects by d2 id.
- `real` starts with `yes`, `no` or `unsure`, then one line of evidence. `unfixed` is one sentence. `fix` is a rough line count.
- `object` ties a finding to a node so the tab can badge it. Optional.
- A drift finding (Plan vs actual) carries `- verdict: <plan verdict>[, note]` instead of `real`, `unfixed` and `fix`.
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

Placement is resolved offline against the stored diff before anything is sent. Commentable lines are those inside a hunk: added and context lines on the right side, removed lines on the left. A comment without its own anchor takes its object's anchor, else the object's first changed file, else the PR's first file, so it is never dropped. A line outside the diff, a binary file, or a symbol whose declaration is not in the diff goes file-level. An AI finding about such a symbol then starts with "About `symbol`:" unless its text names it. The person's own comment is never changed: the comment popup and the confirm say "Lands on the file: the declaration of X is not in the diff" instead.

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
│ 3 mine · 2 AI kept · 1 dismissed · 3 not real  [Publish review · 5 comments ▾] │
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

Nothing is published unless kept. Findings triaged `no` start dismissed and collapse into one counted group, so the person can spot-check them; the footer counts them as "not real" and keeps "dismissed" for the person's own dismissals. `unsure` findings sort first: they ask for the person's judgement. Decisions survive publishing: after a round is published, dismissed findings stay dismissed, there is no "to decide" pill, and keep or dismiss do nothing on a finding already published.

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
- Moves between modules get their own labelled arrow. There is no `moved` status class.
- Noise (generated code, migrations, pure renames) goes into a counted "set aside" box. Its files are still listed in the right column, so nothing is hidden.
- Files that moved without changing collapse into one line.
- Only modules that need it get a detail view. Its kind is `Module map › <module>`, which is how the tab nests it under the overview.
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

- The tab resolves only threads this person started, only when they decided the matter is settled, and only where GitHub allows it (`viewerCanResolve`: GitHub lets the PR author and people with write access resolve, not every reviewer). Other rows in the confirm are disabled with the reason. Threads started by others are never touched.
- When round 2 opens, the tab reads the threads once, quietly and read-only, so each card says from the start why its thread can't be resolved. Without `gh`, offline or signed out nothing is shown; the first Publish press then says what is wrong.
- New code since round 1 is outlined with the existing "since" tags and gets findings like in round 1.

## Publishing

One press on **Publish review** reads the PR (read-only `gh` calls), opens a confirm, and then posts a submitted GitHub review.

REST can't put file-level comments in a review, so publishing uses GraphQL: create a pending review on the inspected commit, add every comment with `addPullRequestReviewThread` (`subjectType` FILE or LINE) and every round-2 reply with `addPullRequestReviewThreadReply`, then submit with the verdict. A pending review is visible only to its author.

The marker `.architect/inspect-<pr>.publishing` is both the crash note and the lock:

- **Lock.** Right before anything happens, the run reads the marker. A marker another run wrote less than 3 minutes ago is *fresh*: a publish is running in another tab or window, so this one stops with "A publish is already running for this pull request" and never reads, cleans up or posts anything against it (the prepare step refuses the same way, before any `gh` call). Otherwise the run *claims* the marker (its run id and the time, keeping what an earlier marker knew) and rewrites it before every `gh` call, so a live run's marker is never older than the lease (every call times out after a minute). A run that fails lets go: the run id is dropped, the marker stays when it names a review the next publish must check, and goes otherwise. A marker whose run died (Herdr closed) is *stale* once the 3 minutes pass, and goes through the recover path; pressing Publish earlier says so ("clears by itself within 3 minutes"). A marker that changed between the confirm and the press ("Another publish changed things meanwhile") sends the person back through Publish.
- **Crash note.** As soon as the pending review exists, the marker gets its id and the planned comments, so the next publish can clean up after a crash, or record a review that did go out without posting it twice. If that write fails, the pending review is taken back and nothing is posted. The marker is removed last, only after the published record and the tab's draft are saved; when either save fails, the toast says the review is on GitHub and what wasn't saved, and the next Publish records it ("Record the last publish").
- **The earlier review must be read.** While a marker names a review, publishing is impossible until GitHub has said what became of it: submitted (record it), pending (clean it up), or gone (`NOT_FOUND`, publish normally). Any failure to ask (a 502, a timeout) blocks with "Couldn't check your earlier publish … Press Publish again in a moment."
- **Deletes and adoptions read first.** A pending review is deleted only right after reading it again, inside the run: Architect's leftover only when every comment on it is one the marker recorded (or, for a run that died before noting the id, when it is empty and newer than that run's marker); this run's own review only when every comment on it is one this run added. A comment the person added there on github.com blocks: the review is left alone and the message says so. After a start that timed out or failed, a pending review is adopted (timeout) or deleted (other failure) only when it is empty and was created after this publish started. A rollback that fails says the truth: with the marker written, the next publish removes the review; without it, the message tells the person to discard it on github.com, with the link.
- **Byte for byte.** The person's own comment, follow-up and summary go to GitHub exactly as typed (leading indentation and trailing whitespace included); only all-whitespace text counts as empty. An AI finding the person edited is theirs: its text goes out exactly as edited, without the "About `X`:" prefix that unedited AI findings get when they land on a file.
- **The published record is never damaged.** Worktree files are written to a temporary file and renamed over the target. A record that doesn't read back whole (no end line and not byte-identical to how the tab writes it, or empty) is never rewritten: Publish and Record it are blocked with "The published record looks cut off", a copy is kept as `inspect-<pr>.published.md.bak`, and the message says to restore or delete it.

Comments the published record already holds for the current round are never posted again; when the confirm opens, kept findings and comments found there are marked published once, with a strip saying so, instead of a warning on every confirm. A pending review the person made on github.com is never touched: publishing stops and says so. Resolves run after the submit succeeded, so a failed publish never leaves threads resolved.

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

- The confirm lists every comment and reply with its full text, exactly as posted, and where it lands, and in round 2 the threads that will be resolved. A long text folds to its first lines with "Show all · 12 more lines". Publish is `⌘↵` or the button; Enter in the summary line does nothing.
- **What is posted is what the confirm showed.** The confirm sends a fingerprint of its comments, replies, resolves, verdict and summary; on Publish the tab reads the inspection, the stored diff, the published record and the saved draft from disk again (its watcher reloads only a moment after a write), rebuilds the confirm from them and compares fingerprints before the first step runs. On any difference it posts nothing, says "The inspection changed while this was open. Review it again." and opens the updated confirm.
- **Verdict default**: Comment. In round 2 it defaults to Approve when every published comment is settled (fixed as stated and still ticked, accepted or let go), no new finding was kept and the person wrote no new comment. Once a round is published the default is Comment again.
- **Own PR**: GitHub doesn't let the author approve; the confirm offers Comment only.
- **Round 2 with nothing to say** (no replies, no new comments, verdict Comment) posts no review, only the resolves.
- **Head moved**: with a full sha in the header the comments go on the inspected commit and the confirm says the PR has new commits. With an abbreviated sha that differs, publishing stops and asks for `/inspect` again. With no sha, the current head is used with a warning.
- **All or nothing**: placements are checked against the diff first, and a failure before the submit deletes the pending review, so nothing is left on the PR. A failed submit is read back before rolling back, because a timeout can hide a success. The error shows in a strip above the footer (with its `gh` command and Try again) and as a toast.
- **The mod publishes, not the agent.** The mod runs `gh` with the person's own login, so what the confirm shows is exactly what is posted. The agent can't approve, publish or reword a review, the same rule as for plans.
- After publishing, the tab reads the threads back, writes `.architect/inspect-<pr>.published.md` and snapshots the inspection. The record is cumulative: it is rewritten each round and keeps earlier entries, comments `C<n>`, follow-up replies `R<n>` with `reply-to`, `resolved: round N`, and threads found on GitHub that the person started outside the tab (`source: github`). Round 2 copies each `C…` entry under `## Published` and adds `verdict`, `reply` and `actual`.

This ends the README's promise that architect makes no network requests. The new promise: the mod's only network use is `gh`, only when the person presses Publish. The agent uses `gh` itself, read-only, to write the inspection.

## Checks

`architect check .architect/inspect-<pr>.md` recognises an inspection by its title line and sections. Everything warns or errors as advice for the agent and never blocks the person, as in `SPEC.md`.

- The plan rules for views: each d2 block compiles, the budget, labelled arrows, known classes only, a title that states a claim.
- A changed file of the PR appears in no anchor and in no set-aside group (warn).
- An anchor names a path or line that is not in the PR (error). A symbol the diff never mentions only warns, because such a comment lands file-level.
- A finding lacks `real`, `unfixed` or `fix`, or `real` does not start with yes, no or unsure (error).
- A finding's `object` is not in any view (error).
- A `verdict` is not one of the four of its view kind (error).
- Round 2: a published comment has no verdict (warn).

The diff checks need the PR's diff. The agent stores it as `.architect/inspect-<pr>.diff` (`gh pr diff`), so `check` itself stays offline. Without it `check` warns once with the exact command and skips the diff rules.

## CLI and skill

- `architect check`, `render` and `open` accept an inspection file and behave as for plans.
- `architect init --inspect <pr>` writes a skeleton inspection. On every command `--inspect <pr>` is short for `.architect/inspect-<pr>.md`.
- `architect open` names the tab `PR #<n>`; the mod picks the Inspection or Plan face from the file.
- `architect setup` also installs the `/inspect` skill. `/review` is usually taken, which is why the name differs.
- The palette gets "Architect: open inspection".

## Where things live

- Inspection: `<worktree>/.architect/inspect-<pr>.md`.
- The PR's diff: `<worktree>/.architect/inspect-<pr>.diff`, written by the agent.
- What was published: `<worktree>/.architect/inspect-<pr>.published.md`, cumulative over rounds. `inspect-<pr>.publishing` exists only while a publish runs or after one crashed.
- Project preferences: `<worktree>/.architect/AGENTS.local.md`. Never written by us.
- Mod state: `~/.config/herdr-app/data/architect/<key>/` as for plans, where the key is a hash of the inspection path. The draft lives in `inspection.json` (never the plan's `state.json`; a draft an earlier build kept in `state.json` is picked up once): kept, edited and dismissed findings, chosen placements, seen modules, the verdict choice, round, thread decisions, and what was published. `snapshots/round<n>.md` holds each published round for the "since round" marks; `gh/` holds GraphQL request bodies only while a call runs (`exec` has no stdin).

## Reuse

| Existing | Use |
|---|---|
| `core/render.js`, `hits.js`, `viewport.js`, `theme.js` | Unchanged |
| `core/plan.js` | Shares the line scanner and the view parser. A new `core/inspection.js` parses anchors, findings, verdicts and published comments |
| `core/lint.js` | View rules shared. Inspection rules added |
| `core/diff.js` | "Since round 1" on views and objects. Inspection views are matched by kind and title, not position |
| `core/session.js` | Comments unchanged. Finding and round state added |
| `core/review.js` | A sibling `core/publish.js` builds the GitHub payload from the session. Pure: no process spawning |
| `ui/*` | Layout, diagram and comment popup shared. The right column, the footer and the confirm differ by document type |

## Verified by spike

`SPIKE-INSPECT.md` holds the evidence and the call sequences. Nothing was posted to GitHub: docs, schema introspection and read-only queries only, and the tab was tested against a fake `gh`.

| # | Assumption | Result |
|---|---|---|
| 1 | File-level and line comments go out as one unit | Verified by introspection, corrected: pending review, threads, submit (see "Publishing"). Not transactional; all-or-nothing comes from deleting the pending review. Unverified until manual test M1–M3. |
| 2 | Reply and resolve through `gh api graphql`; the review's author may resolve | Calls verified by introspection. The permission was wrong: resolving needs PR authorship or write access. Unverified until M6 and M8. |
| 3 | Which lines take an inline comment, offline | Verified by the docs and a parser run on a real diff. GitHub's error for a line outside the diff is unverified (M2). Very large diffs are unverified (M12). |
| 4 | Thread ids are stable between rounds and readable with replies | Verified by read-only observation. Whether the id returned for a pending thread survives the submit is unverified (M5); the tab reads the threads back after submit, so it doesn't depend on it. |
| 5 | `exec("gh", …)` uses the person's login and returns errors the tab can show | Verified from the mod API docs and `gh` failure cases in a shell (exit 4: signed out). Not run from inside Herdr (M10). |
| 6 | Nobody can approve their own PR | Verified by the docs; the confirm offers Comment only. Request changes on your own PR is unverified (M7). |

## Decided during the build

- Moves are labelled arrows. No `moved` status class.
- How the agent gets the PR's code is left to the agent and the preferences. The guide suggests a separate worktree and forbids switching the branch of a worktree the person works in without asking.
- In round 2 the agent also lists, under Published, threads the person started on GitHub directly. The tab shows them as "yours · on GitHub".

## Out of scope for the first version

A code or diff viewer in the tab, comments on a selected piece of text, a list of PRs waiting for review inside Herdr, asking the agent about one finding from the tab, hosts other than GitHub, advice about PR size.

## Build order

All seven steps are built.


1. Spike the GitHub calls above. The publishing design depends on them.
2. `core/inspection.js`, the checks and the CLI, with fixtures and tests. Runs without Herdr.
3. The guide: the AGENTS.md section, the reference pages, the examples, the `/inspect` skill.
4. The Inspection tab for round 1: views, findings, comments, placement.
5. Publishing with the confirm.
6. Plan vs actual.
7. Review vs actual and round 2 publishing.
