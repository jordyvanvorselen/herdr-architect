# Architect

If `~/.config/herdr-app/data/architect/AGENTS.local.md` exists, read it first:
the person's standing preferences for plans (how much detail, which views they
like, naming habits). Architect never writes it, and neither do you, unless the
person asks you to record a preference there.

Architect is **a review loop for architecture plans, inside Herdr**. You write
a plan as one Markdown file with D2 diagrams. The person opens it in a Plan
tab, sees it as a set of views, answers your decisions, comments on boxes,
arrows and steps, and sends one review back to your terminal. You revise the
same file; the tab shows what changed since the review. When the person
approves, you implement the steps.

Use it when the person asks for a plan, a design or an architecture proposal
before code is written. The plan is for a person deciding, not for you
remembering.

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
  `~/.local/bin/architect`. Every command defaults to `./.architect/plan.md`.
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
| `~/.config/herdr-app/data/architect/AGENTS.local.md` | the person's standing preferences | the person |
| `~/.config/herdr-app/data/architect/<plan-key>/` | renders, `snapshots/v<N>.md`, `state.json` (version, draft comments, chosen options) | the tab; don't edit |
| `~/.config/herdr-app/mods/architect/` | the mod, this guide, `reference/`, `examples/`, `d2/classes.d2` | the installer; never write here |

`<plan-key>` is a short hash of the absolute plan path.

## The model: plan, views, decisions, steps, versions

- A **view** answers one question with one diagram. Its heading is
  `<Kind>: <claim>`. Views are `V1`, `V2`, ... by position.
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
