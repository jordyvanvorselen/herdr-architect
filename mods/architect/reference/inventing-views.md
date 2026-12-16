# Inventing a view

The five starting views answer the common questions. Some plans hinge on a
question none of them answers: in which stages does traffic move, who owns
what after the change, which choice leads where. Then design a view for that
question instead of forcing it into a starting one.

## When to invent one

- You can state the question in one sentence and no starting view answers it.
- The answer changes what the person approves. A view that only decorates the
  plan is noise.

Don't invent a view to show the same thing twice, or to hold what belongs in
prose or Risks.

## How to design it

1. Write the question. "In which stages does search traffic move to the index,
   and what lets each stage advance?"
2. Pick the kind label: a short phrase in the same voice as the starting ones,
   "How it rolls out", "Who owns what", "When it happens", "Which way to go".
3. Decide what a shape is and what an arrow is, and keep to it. In a rollout
   map a shape is a stage and an arrow is the condition to advance. Mixing
   meanings in one view is what makes a diagram unreadable.
4. Pick the D2 structure that fits (below).
5. Write the claim as the title: "Traffic moves to the index in four
   reversible stages".

## The grammar every view obeys

The lint checks invented views exactly like the starting ones:

- one ```d2 block under a `### <Kind>: <claim>` heading, the claim four words
  or more;
- at most 9 shapes (12 is an error); containers at most two levels deep;
- a verb-phrase label on every arrow;
- classes only: the five kinds where a shape is a kind of thing, the three
  statuses where something is new, changed or removed; no `style`, no colours;
- ids that match the same thing in other views, so steps can `touches` them.

## Shapes for common inventions

### A rollout map: stages and what lets each advance

```d2
direction: down
dark: "1. dark\nindex built, no reads"
compare: "2. compare\nboth queried, SQL answers"
canary: "3. canary\n10% of reads from index"
full: "4. full\nall reads from index"
dark -> compare: advances when backfill count matches products
compare -> canary: advances when top-10 overlap stays above 90% for a week
canary -> full: advances when p95 stays under 200 ms for three days
rollback: Every stage falls back by setting search.backend to sql {shape: text; near: bottom-center}
```

A `text` shape with `near` carries a rule that holds for the whole view
without another arrow. Avoid d2 keywords as ids: `shadow` is a style keyword and
fails to compile, hence `dark`.

### A timeline: what happens when

```d2
grid-columns: 4
mon: "Monday\nfreeze writes"
tue: "Tuesday\nrun backfill"
wed: "Wednesday\nswitch reads"
thu: "Thursday\ndrop old table"
```

A grid keeps equal columns. Grids take arrows badly; if order is all you
need, the reading direction says it.

### A decision tree: which way to go

```d2
direction: down
q: Is the tenant on the shared database?
move: Move it with pg_dump and restore {class: new}
keep: Leave it, point the new service at it {class: changed}
q -> move: answers no, it has its own cluster
q -> keep: answers yes
```

Only use this when the plan really branches per case. A single choice
for the person is a decision, not a view.

### An ownership map: who owns what after the change

```d2
direction: right
payments: Payments team {
  billing: billing-api {class: service}
  ledger: ledger {class: [store; new]}
}
platform: Platform team {
  gateway: gateway {class: service}
}
platform.gateway -> payments.billing: routes /billing requests to
payments.billing -> payments.ledger: records every charge {class: new}
```

Containers are owners; shapes keep their kind classes, so the vocabulary
still reads the same as in every other view.

## Mistakes agents make

- Inventing a view when a starting one fits. A rollout of one step is a step,
  not a view.
- An invented view without a single new, changed or removed object, when the
  plan changes something it shows.
- Using colour to carry meaning the vocabulary doesn't have. Put the meaning
  in the label or in a container instead.
