# How it flows

The question: **what happens, in order, on the path this plan changes?**

A sequence diagram: who calls whom, in time order, on one path.

## Use it when

- A request path, a message path or a callback changes: a call becomes
  asynchronous, a step moves between services, a new hop appears.
- The order of events is where the risk is (a write before a read, a
  notification before the commit).

## Don't use it for

- A path that does not change. If the order of calls is the same as today,
  the what-changes view already says enough.
- Every branch. Show the one path that changed or the one that can go wrong.
  Retries, errors and timeouts go in prose under the diagram, in Risks, or in a
  states view (`what-states.md`).

## Template

```d2
shape: sequence-diagram
caller: <who starts it> {class: person}
svc: <ServiceName> {class: [service; changed]}
newthing: <NewComponent> {class: [service; new]}
store: <table> {class: [store; new]}
caller -> svc: <request, as the code names it>
svc -> store: <verb phrase> {class: new}
svc -> caller: <answer> {class: changed}
newthing -> store: <verb phrase> {class: new}
```

- Declare the actors first, in the order you want them left to right.
- Actors count against the 9-shape budget; messages don't, but the lint warns
  above 10 messages.
- Status classes work on messages: mark new and changed calls.

## A good example

```d2
shape: sequence-diagram
owner: Account owner {class: person}
api: ExportController {class: [service; changed]}
jobs: export_jobs {class: [queue; new]}
worker: export-worker {class: [service; new]}
mail: email provider {class: external}
owner -> api: POST /exports
api -> jobs: inserts pending job {class: new}
api -> owner: answers 202 with job id {class: changed}
worker -> jobs: claims job with SKIP LOCKED {class: new}
worker -> jobs: marks job done {class: new}
worker -> mail: sends signed link {class: new}
mail -> owner: delivers email {class: new}
```

Why it works: it shows the one thing the person must believe, that the
request answers before the work is done, and the arrow `answers 202 with job
id` sits above all the worker's arrows. One path, seven messages.

## A bad example

```d2
shape: sequence-diagram
u: User
a: API
q: Queue
w: Worker
d: DB
u -> a: request
a -> q: job
a -> u: ok
w -> q: poll
q -> w: nothing
w -> q: poll
q -> w: job
w -> d: query
d -> w: error
w -> d: query again
d -> w: rows
w -> q: done
```

What is wrong: it tries to show polling, an error and a retry on one path, so
the change is buried. One-letter ids and generic names ("API", "DB") can't be
found in the code. Nothing is marked as new or changed.

## Mistakes agents make

- Drawing return arrows for every call. Show an answer only when it matters
  (the 202 above is the point of the view).
- Using a sequence diagram for structure. If no order matters, it is a
  what-changes view.
- More than 6 actors. The diagram gets wider than the tab; leave out actors
  that only pass a call through.
- Labels in code syntax (`insertJob(ctx, payload)`). Write what happens, with
  the code's names: "inserts pending job".

## In an inspection

The same view serves a pull request: draw the one path the PR changes or puts
at risk, as the code now runs it. It is the place to show a finding that lives
in the order of things (an event sent before the commit, a check that runs
after the work is queued). Anchor the actors to their files
(`- anchor <actor>: symbol <path>#<method>`), so a click on one lands a
comment in the right place.
