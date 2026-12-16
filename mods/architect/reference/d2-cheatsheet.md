# D2 for plans

Only the D2 a plan needs. Architect renders with D2 0.11. The tab adds the
theme and the shared classes (`d2/classes.d2`) in front of your block, so you
never import or define anything.

## Shapes, labels, ids

```d2
api: ExportController
worker: export-worker {class: [service; new]}
```

- `api` is the id, `ExportController` the label. Ids are what comments, steps
  and the revision diff hold on to: short, lowercase, stable. Labels can change
  freely.
- A label with a newline or special characters goes in quotes:
  `dark: "1. dark\nindex built, no reads"`.
- Don't use D2 keywords as ids: `shadow`, `label`, `shape`, `style`, `icon`,
  `near`, `width`, `height`, `direction`, `class`, `link`, `tooltip`. They
  fail to compile or change the meaning.

## Containers

```d2
gateway: gateway {
  class: [service; changed]
  limiter: RateLimiter {class: [service; new]}
  router: router {class: service}
}
client: API client {class: external}
client -> gateway.limiter: sends request with API key
```

- Refer to a nested shape by its path: `gateway.limiter`. That path is also the
  id you use in `touches`.
- At most two levels deep. Containers don't count against the shape budget.
- A container's name sits in its top-left corner (the shared classes put it
  there), so arrows entering from above don't cross it.

## Connections

```d2
a: api {class: service}
b: export_jobs {class: queue}
a -> b: inserts pending job {class: new}
a -> b: deletes old jobs {class: removed}
```

- `->` one way, `<->` both ways. Every connection needs a label.
- The id of a connection is `(a -> b)[0]`; the second one between the same
  shapes is `(a -> b)[1]`. D2 files a connection under the closest container
  both ends share, wherever you declare it: `gateway.limiter -> gateway.router`
  has the id `gateway.(limiter -> router)[0]`, while `client -> gateway.limiter`
  is `(client -> gateway.limiter)[0]`. Write that form in `touches`.

## Classes

- Kinds: `service`, `store`, `queue`, `person`, `external`. Statuses:
  `new`, `changed`, `removed`. No status class means unchanged.
- One class: `{class: new}`. Several: `{class: [service; new]}`.
- Never `style.*`, never a colour, never a font. The lint fails inline
  `style.fill`, `style.stroke`, `style.font-color`, `style.font` and the like.

## Direction

`direction: down` (default) or `direction: right`, at the top of the block.
Chains and pipelines read best `down` in the tab's centre column; wide fan-outs
read best `right`. Try both when a render tangles.

## Sequence diagrams

```d2
shape: sequence-diagram
owner: Account owner {class: person}
api: ExportController {class: [service; changed]}
owner -> api: POST /exports
api -> owner: answers 202 with job id {class: changed}
```

- `shape: sequence-diagram` on the first line turns the whole block into one.
  Write the hyphenated names (`sequence-diagram`, `sql-table`, `primary-key`,
  `foreign-key`): D2 0.11 still accepts the underscored ones but warns, and the
  lint passes D2's warnings on to you.
- Actors appear left to right in declaration order. Messages run top to bottom
  in the order written. A self-message is `api -> api: ...`.

## sql-table

```d2
jobs: export_jobs {
  shape: sql-table
  class: new
  id: uuid {constraint: primary-key}
  account_id: uuid {constraint: foreign-key}
  status: text {constraint: new}
}
```

- Each line inside is a column: `name: type`. Constraints: `primary-key`,
  `foreign-key`, `unique`, or any word, which is shown as written; use `new`
  and `removed` to mark a single column.
- Connect columns for foreign keys: `jobs.account_id -> accounts.id: belongs to`.
- Give a table a status class only. `sql-table` already says what it is; a kind
  class adds nothing.

## Grid

```d2
grid-columns: 3
w1: worker 1 {class: [service; new]}
w2: worker 2 {class: [service; new]}
w3: worker 3 {class: [service; new]}
```

Equal cells in rows (`grid-columns`) or columns (`grid-rows`). Good for
timelines and side-by-side stages; arrows in a grid route poorly.

## Notes with near

```d2
api: orders-api {class: service}
note: 14 other endpoints are unchanged {shape: text; near: bottom-center}
```

A `text` shape with `near` (`top-center`, `bottom-center`, `bottom-right`,
...) places one short note. Don't put the view title here: the heading in
`plan.md` is the title, and the tab shows it.

## Markdown in a shape

```d2
why: |md
  **Why a table, not a queue**
  - no new infrastructure
  - jobs survive a restart
|
```

Renders headings, bold, lists and inline code. Use it sparingly: prose belongs
under the view heading, where it can be longer and stays readable.

## What not to use

| Feature | Why not |
|---|---|
| `style.*`, colours, fonts | the classes and the person's theme decide the look; the lint fails it |
| `vars` and `d2-legend` | the tab adds the theme itself; the legend renders as a white box that ignores the theme |
| `layers`, `scenarios`, `steps` boards | D2 writes one file per board; a view renders as one diagram, so the extra boards never show. Use separate views |
| `tooltip`, `link` | they don't work inside the tab's image; the text is lost |
| remote `icon:` URLs | need the network at render time; the lint fails them |
| animation (`--animate-interval`) | the tab shows a static frame at best |
| imports (`...@file`) | the tab already adds the theme and classes; a plan that imports other files depends on paths the person never sees |
