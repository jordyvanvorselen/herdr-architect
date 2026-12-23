# Architect

If `~/.config/herdr-app/data/architect/AGENTS.local.md` exists, read it first:
the person's standing preferences for plans and inspections (how much detail,
which views they like, naming habits, which reviewer to run). Then read
`<worktree>/.architect/AGENTS.local.md` if it exists: this project's
preferences, which win where the two differ. Architect never writes either
file, and neither do you, unless the person asks you to record a preference.

Architect is **a review loop for architecture plans, inside Herdr**. You write
a plan as one Markdown file with D2 diagrams. The person opens it in a Plan
tab, sees it as a set of views, answers your decisions, comments on boxes,
arrows and steps, and sends one review back to your terminal. You revise the
same file; the tab shows what changed since the review. When the person
approves, you implement the steps.

Use it when the person asks for a plan, a design or an architecture proposal
before code is written. The plan is for a person deciding, not for you
remembering.

Architect also **inspects pull requests**: `/inspect <pr>` turns a PR into
diagrams and triaged findings that the person reviews and publishes from an
Inspection tab. Everything about that is in "Inspections" at the end; the
visual vocabulary and the view rules are shared.

## The loop

1. Write `.architect/plan.md` in the worktree (`architect init` writes a skeleton
   when there is none; never `--force` it over a plan that was reviewed).
2. `architect check`: fix every error, and every warning you can't argue away.
3. `architect render --out "${TMPDIR:-/tmp}/architect"` and **look at each PNG**.
   Fix what reads badly (see "Seeing your diagrams"), then check again.
4. `architect open` from your own terminal: it opens the Plan tab and records
   `$HC_TERMINAL_ID` as the terminal the review goes back to.
5. **Stop and wait.** Say in one line that the plan is open for review, then end
   your turn. The review arrives in your terminal as a message.
6. Read `.architect/review.md`, revise the same `plan.md`, run steps 2 and 3
   again. The open tab follows the file on its own.
7. On approval, implement the steps in order, one PR group at a time.

## Two sides

- **`architect`**, the CLI (`check`, `render`, `open`, `init`, `guide`), linked to
  `~/.local/bin/architect`. Every command defaults to `./.architect/plan.md`;
  `--inspect <pr>` means `./.architect/inspect-<pr>.md`.
  `architect guide` prints the path of this file; `reference/` and `examples/`
  sit next to it.
- **The Plan tab**, the Architect mod in Herdr: it renders each view in the
  person's theme, runs the same lint, keeps their draft comments and answers,
  and sends the review with `hc send` to the terminal that opened it.

## What you can and can't do

You can: draw any number of views of any kind, invent a view type when the
starting ones don't fit, mark every shape and arrow as new, changed or removed,
ask the person decisions with 2 to 4 options, group steps into PRs, render your own
diagrams to PNG and look at them, and revise as often as the review asks.

You can't: choose colours, fonts or line styles (classes decide them; the tab
follows the person's theme); add a `d2-legend` (it ignores the theme); use
remote icons, tooltips, links, animation or multi-board diagrams (they don't
show in the tab); keep more than one plan per worktree; write in the mod folder
`~/.config/herdr-app/mods/architect/` (any write there reloads the mod, and the
next install replaces it); edit `.architect/review.md` (overwritten on every
send); approve or send a review yourself.

## What plans are written in

Markdown for the frame (title, goal, decisions, steps, risks) and **D2** for
the diagrams, one ```d2 block per view. D2 0.11 is the renderer; the tab adds
the theme and the shared classes before your source, so a block holds only
structure and classes: no `vars`, no imports, no `style`. Open
`reference/d2-cheatsheet.md` when you need syntax beyond containers, labelled
arrows and classes: sequence diagrams, `sql-table`, grids, notes.

## Changing things safely

- `architect check` lints the plan and compiles every d2 block. Errors exit 1,
  warnings exit 0. Every message names the view (`V2`), step or decision and
  says what to do. Run it after every edit; never open a plan that fails it.
  The tab shows the same result in its footer, so the person sees what you left.
- **Escape hatch:** the plan is a plain file. If the tab shows something odd,
  close it and run `architect open` again; it rebuilds from `plan.md`. Every
  version the person reviewed is kept as
  `~/.config/herdr-app/data/architect/<plan-key>/snapshots/v<N>.md`; copy one
  back over `plan.md` to undo a bad revision.

## Seeing your diagrams

`architect render --out <dir>` writes `V1.png` and `V1.svg`, `V2.png`, ... per
view, in a built-in dark theme (`--light` for light; the tab uses the person's
theme: colours differ, layout is the same). Read every PNG before you open the tab. Look for:

- labels that overlap a shape or each other, arrows that cross, a view much
  wider than tall or the reverse;
- a view whose point you can't see in two seconds.
Fix it by changing `direction` (`right` or `down`), grouping related shapes
in a container, dropping shapes that don't serve the claim, or splitting the
view. Render to a folder outside `.architect/`: the tab watches that folder.

## The files

| File | What it is | Written by |
|---|---|---|
| `<worktree>/.architect/plan.md` | the plan, the only file you edit | you |
| `<worktree>/.architect/review.md` | the last review the person sent | the tab, overwritten per send |
| `<worktree>/.architect/inspect-<pr>.md` | an inspection of a pull request | you |
| `<worktree>/.architect/inspect-<pr>.diff` | the PR's diff, from `gh pr diff <pr>` | you |
| `<worktree>/.architect/inspect-<pr>.published.md` | what the tab published in every round, with thread ids | the tab, added to after each publish |
| `~/.config/herdr-app/data/architect/AGENTS.local.md` | the person's standing preferences | the person |
| `<worktree>/.architect/AGENTS.local.md` | this project's preferences | the person |
| `~/.config/herdr-app/data/architect/<plan-key>/` | renders, `snapshots/v<N>.md`, `state.json` (version, draft comments, chosen options) | the tab; don't edit |
| `~/.config/herdr-app/mods/architect/` | the mod, this guide, `reference/`, `examples/`, `d2/classes.d2` | the installer; never write here |

`<plan-key>` is a short hash of the absolute plan path.

## The model: plan, views, decisions, steps, versions

- A **view** answers one question with one diagram. Its heading is
  `<Kind>: <claim>`. Views are `V1`, `V2`, ... by position. (An inspection
  pairs its views between rounds by kind and title instead: see "The
  inspection file".)
- A **decision** is a fork only the person can settle: `D1`, `D2`, ... as you
  number them, 2 to 4 options, at most one recommended.
- A **step** is one small piece of implementation, numbered, with the steps it
  depends on, the diagram ids it touches and the PR it lands in. Selecting a
  step in the tab outlines what it touches in the shown view.
- An **object** is a shape or a connection, identified by its d2 id: `api`,
  `gateway.limiter`, `(api -> jobs)[0]` (connection ids inside containers:
  `reference/d2-cheatsheet.md`). Comments, step highlights and the revision
  diff all hang on these ids.
- A **version** goes up (v1, v2, ...) each time `plan.md` changes after a
  review was sent. The tab diffs it against the last reviewed snapshot: views by
  source, objects by id and label, steps and decisions by id and text.

## The plan file

````markdown
# <Plan title>

> Goal: <one sentence: the outcome, not the activity>

## Decisions
### D1: <question for the person>
- (recommended) <option>: <what it costs, in one sentence>
- <option>: <what it costs>
<optional context paragraph>

## Views
### <Kind>: <title that states the claim>
<optional prose: one to three sentences that annotate the diagram>
```d2
<structure and classes only>
```

## Steps
1. <step title>
   - touches: <d2 id>, <d2 id>
   - pr: A
2. <step title>
   - depends: 1
   - touches: <d2 id>
   - pr: A
   <optional detail lines>

## Risks
- <risk>: <what you will do about it>
````

- Section order is fixed. `Views` and `Steps` are required.
- One d2 block per view, no more, no fewer.
- Kinds to start from: `What changes`, `How it flows`, `What order`,
  `What data`, `What states`. Any other label is allowed for an invented view.
  The first view is `What changes`.

## The visual vocabulary

Shape means kind; colour means change status. Apply both as classes:
`{class: [service; new]}` on a shape, `{class: new}` on an arrow.

| Kind class | Use for |
|---|---|
| `service` | something you run: an API, a worker, a cron job, a frontend |
| `store` | something that keeps data: a database, a table, a bucket, a cache |
| `queue` | something that holds work in order: a queue, a topic, a stream, a job table |
| `person` | a human actor: a user, an operator, a support agent |
| `external` | a system you don't own: a payment provider, an email service |

| Status class | Means |
|---|---|
| `new` | does not exist yet |
| `changed` | exists and this plan changes it |
| `removed` | exists and this plan deletes it |
| (none) | exists and stays as it is |

Set `shape:` only where D2 needs it for structure (`sequence-diagram`,
`sql-table`, `text`); everything else gets its shape from its kind class.
A state, a step or a stage has no kind: give it a status class or nothing.

## Choosing views

Choose views per plan. Each starting kind has a reference page with a template,
a good and a bad example, and the usual mistakes; open it before you write
that view.

| Kind | Question it answers | Include when | Page |
|---|---|---|---|
| What changes | which parts are added, changed, removed? | always, as V1 | `reference/what-changes.md` |
| How it flows | what happens, in order, on the path that changes? | a request or message path changes | `reference/how-it-flows.md` |
| What data | which stored data is added or changed? | a table, column, key or file layout changes | `reference/what-data.md` |
| What states | which statuses exist and what moves between them? | status logic changes | `reference/what-states.md` |
| What order | in which order is it built, in which PRs? | always, unless the plan is one step | `reference/what-order.md` |
| anything else | a question none of these answer: rollout, ownership, timeline | the plan hinges on it | `reference/inventing-views.md` |

A small plan has two views. A typical one has four. A plan with seven views is
usually two plans.

## A plan

````markdown
# Rate limits move to the gateway

> Goal: one noisy API client can no longer slow down every other client.

## Views
### What changes: Requests over the limit stop at the gateway
The limit is per API key, so internal jobs with their own key are unaffected.
```d2
direction: down
client: API client {class: external}
gateway: gateway {
  class: [service; changed]
  limiter: RateLimiter {class: [service; new]}
  router: router {class: service}
}
counters: redis {class: [store; changed]}
api: orders-api {
  class: service
  throttle: OrderThrottle {class: [service; removed]}
}
client -> gateway.limiter: sends request with API key
gateway.limiter -> counters: counts requests per key per minute {class: new}
gateway.limiter -> gateway.router: passes requests under the limit {class: new}
gateway.router -> api: forwards request
```

### What order: Log-only mode ships before any request is refused
```d2
direction: right
a: PR A {s1: 1. RateLimiter in log-only mode}
b: PR B {s2: 2. Refuse with 429}
c: PR C {s3: 3. Remove OrderThrottle}
a.s1 -> b.s2: provides a week of real counts
b.s2 -> c.s3: makes the old throttle redundant
```

## Steps
1. Add RateLimiter to the gateway in log-only mode
   - touches: gateway.limiter, counters
   - pr: A
2. Answer 429 with Retry-After above the limit
   - depends: 1
   - touches: gateway.limiter, gateway.router
   - pr: B
3. Remove OrderThrottle from orders-api
   - depends: 2
   - touches: api.throttle
   - pr: C
````

`examples/` has three full plans: `rate-limit-gateway` (small: two views, no
decisions), `async-export` (typical: four views, two decisions, five steps) and
`search-index-rollout` (an invented rollout view).

## Rules

- **Diagrams carry the plan; prose annotates.** The person must understand the
  plan from the views alone: they review the pictures and skim the text.
- **One view answers one question**, and its title states the answer: "Export
  moves out of the request path", never "Architecture". A claim tells the
  person what to check; a topic makes them work it out. The lint wants four
  words or more.
- **Show before and after in one diagram** with `new`, `changed` and `removed`.
  Two diagrams make the person diff by eye, and they miss things.
- **At most 9 shapes per view** (the lint warns above 9 and fails above 12).
  Over budget means the view does two jobs: split it into an overview and a
  detail view. Nest containers at most two levels: deeper nesting buries the
  change.
- **Never write colours, fonts or `style`.** Apply classes. The vocabulary only
  works if it is the same in every plan, and the tab recolours for the theme.
- **Label every arrow with a verb phrase from the source's side**: `queues export
  job`, not `job` or `export`. An unlabelled arrow says only that two things
  touch; the lint fails it.
- **Name things as the code names them**: `ExportController`, `export_jobs`,
  `orders-api`. The person should be able to find each box in the code.
- **Use one id for one thing in every view.** A step's `touches` then highlights
  it wherever it appears.
- **A sequence diagram shows one path**: the changed or risky one. Branches
  belong in prose or a states view; every branch doubles the height.
- **Ask only real decisions**: forks where the answer changes the plan. Give 2
  to 4 options, recommend one, and say in one sentence what each costs. Decide
  everything else yourself; a decision you could have made wastes a round trip.
- **Draw the recommended option.** The views show the plan as it will be if the
  person accepts your recommendations, so approval needs no further revision.
- **Keep steps small and ordered by dependency**, grouped into PRs, each with
  `touches`. A step that touches nothing in any view is invisible in review.
- **Keep d2 ids stable across revisions.** The diff works by id: a renamed id
  shows as one removed and one new object, and comments on the old id lose
  their target. Change the label, keep the id.
- **Revise in place.** Change only what the review asked for, in the same
  `plan.md`. Never start a new plan file: the version history and the diff
  live on this one.
- **Look at your render before you open the tab.** Overlapping labels and
  crossing arrows cost the person more time than they cost you.

## What the lint checks

| Check | Level |
|---|---|
| required sections, fixed order, one d2 block per view | error |
| each d2 block compiles (d2's message, with the view id) | error |
| decisions have 2 to 4 options, at most one `(recommended)` | error |
| more than 9 leaf shapes in a view / more than 12 | warn / error |
| sequence diagrams: actors count as shapes; more than 10 messages | warn |
| a connection without a label | error |
| an unknown class, inline `style.fill`, `style.stroke`, `style.font-color`, `style.font`..., `d2-legend`, a remote icon | error |
| a view title that is missing, repeats the kind, or has fewer than four words | warn |
| `depends` naming a step that doesn't exist, or a dependency cycle | error |
| a `touches` id that exists in no view | error |
| no object anywhere is `new`, `changed` or `removed` | warn |
| the first view is not a "what changes" view | warn |

Read a message as an instruction: `V2 "How it flows" has 12 shapes; the
budget is 9. Split it into an overview and a detail view.` means do exactly
that. Don't silence a check by gaming it (a five-word topic is still a topic).

## Check before you finish

```sh
architect check && architect render --out "${TMPDIR:-/tmp}/architect"
```

Then look at every PNG, and ask: does V1 alone tell the person what the plan
does? Does each diagram prove its title? Does each step say what it touches and
which PR it is in? Would each decision's answer change the plan? Only then
`architect open`, and stop.

## When the review arrives

The tab writes `.architect/review.md` and pastes the same text into your
terminal. It is Markdown with these parts:

- A heading naming the plan and the version reviewed (`# Review of "<title>" (v2)`).
- `## Decisions`: one line per decision, `- D1 <question> **<chosen option>**`,
  marked "(your recommendation)" or "(instead of your recommendation: …)".
  A decision the person left open reads "Not answered yet: keep it open."
- `## Comments`: numbered, each with its target and the comment quoted below
  it. A target reads like ``V2 "How it flows: <claim>", node `backend.worker` "Export worker"``
  (or ``arrow `api -> jobs` ``), a whole view `V2 "How it flows: <claim>"`,
  `step 3 "<title>"`, `D2 "<question>"`, or "the plan as a whole".
- `## What to do`: revise the plan, run check, keep ids stable.

Then:

- Apply each chosen option: redraw the views and steps that depend on it, and
  remove the answered decision from Decisions. Don't renumber the others; ids
  are how the tab tracks them (D1, D3 is fine).
- Leave the open decisions in place.
- Do what each comment asks. If you disagree or can't, say so in your reply in
  the terminal, with the reason; don't quietly ignore it.
- Change nothing the review didn't ask about. Every unasked change shows in
  the diff and has to be reviewed again.
- Run check and render again, then stop and wait for the next review.

An approval is one line: `Plan "<title>" v2 (.architect/plan.md) is approved.
Go ahead and implement it, step by step.` Implement the steps
in order, one PR group at a time. If the code proves the plan wrong, stop,
revise `plan.md`, and ask for another review instead of drifting from it.

## Keep in mind

- The person reviews pictures. If a view needs a paragraph to be understood,
  the view is wrong, not the paragraph too short.
- A view with nothing to show is noise: leave it out.
- One plan per worktree, one file, revised in place.
- After `architect open`, wait. The review comes to you.

# Inspections

An **inspection** turns a pull request into diagrams for the person reviewing
it. You draw what the PR does to the structure, run a reviewer to find
problems, and triage what it finds. The person opens it in the Inspection tab,
skims the views, comments on modules, files and classes, keeps or dismisses
your findings, and publishes everything as one GitHub review with one button.
When the author has pushed, `/inspect <pr>` again checks every published comment
against the new code.

Two passes meet in one place. **The person's pass is structure**: naming, what
belongs in which module, the use of events. Their comments are about a thing,
rarely about a line. **Your pass is correctness**: bugs, by the reviewer the
project chooses. Draw for their pass; find and triage for yours.

## The loop, round 1

1. Read the preferences (see "Preferences"). Note which reviewer they name.
2. Fetch the PR and store its diff next to the inspection:
   `gh pr view <pr> --json number,title,body,baseRefName,headRefName,headRefOid,files`
   and `gh pr diff <pr> > .architect/inspect-<pr>.diff`. `check` and the tab read
   the changed files, their lines and where a comment can land from that file,
   so neither goes online. GitHub refuses the diff of a PR with more than 300
   files (HTTP 406) and leaves the file empty: then fetch the PR's head and use
   `git diff origin/<base>...<head sha>` instead. Write `headRefOid`, the full sha, into the header as
   `commit <sha>`: comments are placed on that version of the code. Read it
   again after storing the diff; if it moved, store both again.
3. Get the PR's code and read it (see "Reading the code").
4. `architect init --inspect <pr>` writes a skeleton when there is none. Write
   the views: a module map first, then what this PR needs.
5. Run the reviewer named in the preferences. With none named, review the PR
   yourself and say so in the inspection's opening line.
6. Triage every finding: is it real, what happens if it stays, how big is the
   fix. Write each one as the comment that would be published.
7. `architect check --inspect <pr>`: fix every error, and every warning you
   can't argue away.
8. `architect render --inspect <pr> --out "${TMPDIR:-/tmp}/architect-<pr>"` and
   **look at each PNG** (see "Seeing your diagrams"). Fix, check again.
9. `architect open --inspect <pr>` from your own terminal. Say in one line that
   the inspection is open, then **stop**.

Nothing comes back to your terminal. The person publishes from the tab, with
their own `gh` login, after a confirmation that shows every comment and where
it lands. If they ask you in the terminal to change the inspection, revise the
same file and keep its ids: their keep and dismiss choices hang on `F1`, `F2`…

## The loop, round 2

The author pushed and replied; the person runs `/inspect <pr>` again.

1. Read `.architect/inspect-<pr>.published.md`: what the tab posted in every
   round so far (it accumulates; each entry names its round), where it landed
   and each thread id. Read the threads and the author's replies, the
   commits since the last round, and store the diff again
   (`gh pr diff <pr> > .architect/inspect-<pr>.diff`). The read-only GraphQL
   query for the threads is in `reference/review-vs-actual.md`.
2. Revise the same `inspect-<pr>.md`: set `round 2` and the new head's
   `commit <sha>` in the header, add a
   **Review vs actual** view as `V1`, update the other views for the new code
   (same object ids; keep a view's kind and title while its claim holds, since
   the tab pairs views between rounds by those, not by position), and add `## Published` with one entry per published comment:
   its thread, the reply, what the code shows, and a verdict. Copy each `C…`
   entry from `published.md` as it is and add `verdict`, `reply` and `actual`
   to its fields, above the quote; the record's extra fields may stay.
3. List the threads the person started on GitHub directly too (the first
   comment is theirs and `published.md` doesn't have the thread), with the
   line "Written on GitHub directly, not from the tab." Threads other people
   started are context; never list or judge them.
4. New code since the last round gets findings, as in round 1. Finding ids may
   start again at `F1` (`F1` in round 2 is a new finding): the tab starts every
   round's decisions fresh.
5. Check, render, look, open, stop.

## What you can and can't do

You can: draw any number of views of any kind, decide what counts as a module
when the preferences don't say, set noise aside, run any reviewer skill, triage
its findings (including "this is not a problem"), propose where every comment
lands, write the text of your findings, and read GitHub with read-only `gh`
calls.

You can't: publish, approve, reply, resolve, or post anything to GitHub. No
`gh pr review`, no `gh pr comment`, no `gh api` call that writes. The tab
does all of it when the person presses Publish, and shows them first exactly
what will be posted. You also can't see, triage, rewrite or shorten the
person's own comments: they live in the tab and are published exactly as
written. Under `## Published` you quote what was posted, word for word. Don't
edit `.architect/inspect-<pr>.published.md` or the tab's state, don't delete a
finding to hide it (triage it `no`: the person can spot-check it), and don't
write either preferences file.

## Preferences

Preferences are prose the person writes. Read both, in this order; the project
file wins where they differ:

1. `~/.config/herdr-app/data/architect/AGENTS.local.md`: the person's standing
   preferences, for plans and inspections.
2. `<worktree>/.architect/AGENTS.local.md`: this project's.

Lines you will find there: "Use the review-pr skill to find problems",
"Modules are the Spring Modulith modules", "Set aside everything under
generated/", "Check out PRs in a new worktree". **The reviewer is named in
prose**: run the skill or tool it names, as it says. When none is named, use
whatever review ability you have and say so in the opening line: "No reviewer
skill is named in your preferences, so these findings come from my own
review." When one is named, say which: "Findings by the review-pr skill."

## Reading the code

How you get the PR's code is up to you and the preferences: a checkout in the
current worktree, a new worktree, or reading through `gh`. Never switch the
branch of a worktree the person is working in, or check out over uncommitted
work, without asking. A separate worktree is the safe default:
`git fetch origin pull/<pr>/head:pr-<pr>` and `git worktree add ../pr-<pr> pr-<pr>`.
Wherever you read the code, write the inspection in the worktree you run in,
where `architect open` runs.

## The inspection file

`<worktree>/.architect/inspect-<pr>.md`, one per PR, next to `plan.md` and other
inspections. The diff you stored sits beside it as `inspect-<pr>.diff`.

````markdown
# PR #<n>: <PR title>

> Base: <branch> · Head: <branch> · commit <head sha> · <n> files · round <n>
> <opening line: which reviewer found the problems; what is set aside>

## Views
### Module map: <title that states the claim>
<optional prose: one to three sentences>
```d2
<structure and classes only>
```
- anchor <d2 id>: <level> <path>[#symbol][:line]
- files <d2 id>: <paths or globs>
- aside <d2 id>: <paths or globs>

### Plan vs actual: <claim>
```d2
<the approved plan's view>
```
- verdict <d2 id>: <verdict>[, <note>]
- plan: "<plan title>" v<n>[, approved <date>], steps <which this PR covers>
- decision <D id> <the question, short>: <honoured|not honoured>[, <note>]

## Findings
### F1: <the problem in a few words>
- anchor: <level> <path>[#symbol][:line]
- object: <d2 id>
- real: <yes|no|unsure>, <one line of evidence>
- unfixed: <what happens if it stays, one sentence>
- fix: ~<n> lines
<the comment as it would be published>

## Published
### C1: <where it was posted>
- thread: <GitHub thread id>
- verdict: <verdict>
- reply: <the author's reply, one line>
- actual: <what the code shows now>
- anchor: <level> <path>[#symbol][:line]
- object: <d2 id>
> <the comment exactly as it was posted>
````

- Sections in this order. `Views` is required; `Findings` is optional (a PR can
  be clean); `Published` only from round 2 on.
- The header line is parsed: keep its parts and the `·` separators. The file
  count is the stored diff's. `commit` is the full `headRefOid` the diff came
  from. When the PR's head has moved past an abbreviated or missing sha, the tab
  won't publish and asks for `/inspect` again; with the full sha it places the
  comments on the version you inspected and says so.
- Views follow the plan rules: one d2 block, a kind and a claim, classes only,
  every arrow labelled, at most 9 shapes.
- **Anchors, verdicts and file groups are list lines after the d2 block, never
  inside it**: d2 would read `anchor:` as a child shape.
- Ids: views `V1…` by position, findings `F1…` and published comments `C1…` as
  you number them, objects by d2 id. While you revise within a round, keep them
  all: the person's keep and dismiss choices hang on them.
- Between rounds, **object ids stay stable**: the "since round 1" outlines and
  Review vs actual hang on them. Views are matched by kind and title, not by
  position, so Review vs actual can go first in round 2 (a reworded title still
  pairs when it is the only view of its kind, or shares enough objects). `C…`
  ids are copied from `published.md` as they are. Finding ids may restart at
  `F1` each round.
- A finding's fields come first, then its text. Everything after the fields is
  published, Markdown included.

## Anchors

An anchor says where a comment lands on GitHub. Every published comment lands
somewhere in the diff, so every comment has a thread that can be answered and
resolved.

| Level | Write | Lands on GitHub as |
|---|---|---|
| `module` | `module src/orders/OrderService.kt` (a file or a folder) | a comment on the file you name: the most logical place for the module |
| `file` | `file src/orders/OrderPlaced.kt` | a file-level comment |
| `symbol` | `symbol src/orders/OrderService.kt#placeOrder` | inline on its declaration; file-level, naming it, when the declaration is not in the diff |
| `line` | `line src/orders/OrderService.kt:42` | inline on that line |

- A line number is the line after the change (`42` or `R42`). For a removed
  line, the line before it, with `L`: `line checkout/services.py:L20`.
- Name one line, not a range. A line outside the diff is an error in `check`:
  GitHub would only take it as a file-level comment.
- **The most logical landing place for a module comment** is where a reader of
  the module starts: the file that defines it (`package-info.java`, `apps.py`,
  `index.ts`, the build file) when the PR changes it, else its central changed
  class. Never a test, a generated file or a file that only moved.
- Give every box an anchor; give module boxes a `files` line too. The person
  sees the landing place in the comment popup and can pick another file of the
  module there.
- An object without an anchor can still be clicked; its comment lands on the
  object's first changed file. Anchor it yourself: you know better.

## Findings and triage

Run the reviewer, then triage **every** finding before it reaches the file.
The person decides what is published; you decide what they have to look at.

- `real`: `yes`, `no` or `unsure`, then one line of evidence you checked in
  the code. **Triage honestly.** `no` findings start dismissed in the tab and
  collapse into one counted group the person can spot-check; keep them in the
  file with the evidence that clears them. `unsure` sorts first: it asks for
  the person's judgement, so say exactly what you could not settle.
- `unfixed`: what happens if it stays, in one sentence, in terms of users or
  operators ("status changes are lost after one failed delivery"), not code.
- `fix`: a rough line count (`~15 lines`).
- `anchor`: where the fix goes, usually a line. `object`: the box the tab badges.
- **The text is the comment as it will be published, in the person's voice**:
  short, concrete and kind. Name the code, say what happens, ask or suggest one
  change. One problem per finding. No "the AI found", no severity labels, no
  preamble. A question when you are not sure ("Is `attempt` zero-based
  here?"), a suggestion when you are ("Could this publish after the commit?").
- Drift from an approved plan is a finding too, with `- verdict: <plan verdict>`
  in place of the three triage fields (`reference/plan-vs-actual.md`).

## Choosing views

| Kind | Question it answers | Include when | Page |
|---|---|---|---|
| Module map | which modules change, how much, how do they depend on each other? | always, as V1 (round 1) | `reference/module-map.md` |
| Module map › <module> | what changes inside this module? | a large PR, for the modules that need a closer look | `reference/module-map.md` |
| Events | who sends and who listens to the events this PR touches? | events, signals, messages or listeners change | `reference/events.md` |
| How it flows | what happens, in order, on the path the PR changes? | a call path changes, or a finding lives in the order | `reference/how-it-flows.md` |
| Plan vs actual | was it built as the approved plan says? | the PR implements an architect plan | `reference/plan-vs-actual.md` |
| Review vs actual | was each published comment fixed as the author says? | round 2 and later, as V1 | `reference/review-vs-actual.md` |
| anything else | a question none of these answer | the review hinges on it | `reference/inventing-views.md` |

A small PR has one or two views. A large one has an overview, two or three
detail views and an events or flow view. There is no advice about PR size: a
large PR is the author's choice; your job is to make it reviewable.

## Strong recommendations

- **Module map first.** It is what the person reads first and comments on most.
- **Two levels above about 9 boxes**: an overview with one box per module, then
  `Module map › <module>` detail views for the modules that need one.
- **Counts on module boxes**, as label text: `"alarm\n14 files + 8 tests · +980 −40\n9 new · 5 changed"`.
  **Tests are a second count**, so they stay next to what they test.
- **Moves are labelled arrows**: `element -> alarm: moved 6 files {class: changed}`.
  There is no `moved` class. Files that moved unchanged collapse into one text line.
- **Set noise aside** in one dashed, counted box (`{style.stroke-dash: 4}` with
  `- aside <id>: <globs>`): generated code, migrations, lock files, pure
  renames. Its files stay listed in the tab; nothing is hidden.
- **Every changed file has a home**: a box's `files` or anchor, or the
  set-aside box. `check` warns about the rest.
- **Titles state a claim**: "Payments leave checkout and report back through
  signals", never "Module map" or "Overview". The person reads the title, then
  checks the picture against it.
- **Mark what changed** with `new`, `changed` and `removed`, exactly as in a plan.
- **Name boxes as the code does**, so the person can find each one.
- **Keep object ids stable across rounds**, and reuse round 1's ids in Review
  vs actual. Views pair up by kind and title, so their order may change.
- **Look at your renders** before you open the tab.

## What the check checks for inspections

Everything a plan's views get (compiles, budget, labelled arrows, known
classes, a title that states a claim), plus:

| Check | Level |
|---|---|
| title not `# PR #<n>: <title>`; a number that doesn't match the file name | error; warn |
| header line missing or lacking base, head, file count or round | warn |
| sections unknown, twice or out of order; `Views` missing or empty | warn / error |
| no stored diff (anchors and files are then not checked) | warn |
| an anchor whose path the PR doesn't change, or whose line the diff doesn't show | error |
| a symbol anchor whose symbol the diff never mentions (it lands file-level) | warn |
| anchors, verdicts or file groups on an object the view doesn't have | error |
| a changed file in no anchor, `files` group or set-aside group | warn |
| a finding without `real`, `unfixed` or `fix`, or `real` not starting with yes, no or unsure | error |
| a finding without text, or with no anchor and no object | error |
| a finding's `object` in no view | error |
| a verdict that isn't one of its view kind's four, or on a view without verdicts | error |
| round 2: a published comment without verdict, thread or quote | warn |

## Check before you finish

```sh
architect check --inspect <pr> && architect render --inspect <pr> --out "${TMPDIR:-/tmp}/architect-<pr>"
```

Then look at every PNG and ask: does V1 alone tell the person what this PR does
to the structure? Can they find every box in the code? Would they publish each
finding's text as written? Is every `no` backed by evidence, and does every
`unsure` say what is unsure? Only then `architect open --inspect <pr>`, and stop.

`examples/` has three full inspections, each with its stored diff:
`inspect-rate-limiter` (small, with Plan vs actual against the
`rate-limit-gateway` plan), `inspect-payments-split` (large: overview, a detail
view, events, a set-aside box and moves) and `inspect-mute-channels` (round 2,
with Review vs actual).
