# What changes

The question: **which parts of the system does this plan add, change or remove,
and how do they connect afterwards?**

Every plan starts with this view, as `V1`. It is the view the person reads
first and the one they return to; if they read nothing else, this view should
still tell them what the plan does.

## Use it when

- Always. It is the one view no plan leaves out.

## Don't use it for

- The order of calls on one path: that is a flow view (`how-it-flows.md`).
- Column-level detail of a table: that is a data view (`what-data.md`).
- The whole system. Show the parts the plan touches plus the one or two
  unchanged neighbours that make the change understandable. Everything else is
  noise.

## Template

```d2
direction: down
caller: <who starts it> {class: person}
svc: <ServiceName as in the code> {class: [service; changed]}
newthing: <NewComponent> {class: [service; new]}
store: <table or bucket> {class: [store; new]}
oldthing: <ComponentBeingDeleted> {class: [service; removed]}
caller -> svc: <verb phrase>
svc -> newthing: <verb phrase> {class: new}
newthing -> store: <verb phrase> {class: new}
svc -> oldthing: <verb phrase> {class: removed}
```

Title: the outcome in one claim. "Export moves out of the request path",
"Requests over the limit stop at the gateway".

## A good example

```d2
direction: down
owner: Account owner {class: person}
web: web-app {class: [service; changed]}
api: ExportController {class: [service; changed]}
jobs: export_jobs {class: [queue; new]}
worker: export-worker {class: [service; new]}
db: postgres {class: store}
files: exports bucket {class: [store; new]}
owner -> web: clicks Export CSV
web -> api: POST /exports {class: changed}
api -> jobs: inserts pending job {class: new}
api -> db: streams every order row {class: removed}
jobs -> worker: feeds pending jobs to {class: new}
worker -> db: reads orders 5,000 at a time {class: new}
worker -> files: uploads the CSV {class: new}
```

Why it works: before and after are in one picture. The removed arrow
(`streams every order row`) sits next to the new path that replaces it, so the
person sees the whole change without comparing two diagrams. Seven shapes,
every arrow a verb phrase, every name findable in the code.

## A bad example

```d2
direction: right
frontend: Frontend
backend: Backend
database: Database {class: store}
queue: Queue {class: queue}
worker: Worker
frontend -> backend: API
backend -> database: data
backend -> queue: jobs
queue -> worker: jobs
worker -> database: data
```

What is wrong: nothing is marked `new`, `changed` or `removed`, so the person
cannot tell what the plan changes. The names are categories ("Backend"), not the
code's names. The arrow labels are nouns ("data", "jobs") that say nothing about
what happens.

## Mistakes agents make

- Drawing the target architecture only. Without `removed` the person never sees
  what goes away, and that is usually what they worry about.
- Marking everything `new` or `changed`. Status is for what this plan touches;
  a neighbour that stays the same gets no status class.
- Adding every service in the system "for context". Keep only the neighbours
  that make the change understandable.
- Two shapes for one thing ("Postgres" and "orders table") in the same view.
  Pick the level that shows the change.
- Arrow direction against the flow of work. Dagre lays shapes out along the
  arrows. If a view tangles, draw the arrow the way the work moves (`jobs ->
  worker: feeds pending jobs to` instead of `worker -> jobs: claims`) and keep
  the label true from the source's side.
