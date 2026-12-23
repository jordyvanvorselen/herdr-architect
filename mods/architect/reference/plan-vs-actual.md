# Plan vs actual

The question: **was this pull request built as the approved plan says?**

An inspection view for a PR that implements an architect plan. It is the plan's
own view, with a verdict on each part this PR was meant to build.

## Use it when

- The PR was built from an approved architect plan: a `.architect/plan.md` in
  the PR's branch or in this worktree, a plan the PR description names, or one
  the person points you to. The approved version is kept as
  `~/.config/herdr-app/data/architect/<plan-key>/snapshots/v<N>.md`; judge
  against that one when the file changed after approval.

## Don't use it for

- A PR without a plan. Don't reconstruct one from the code.
- Parts that belong to later steps. Scope follows the plan's steps: find which
  steps this PR covers (their `pr:` group, the PR description, the commits)
  and judge only those. A part of a later step is not missing.

## How to build it

1. Copy the plan's view as it is, usually `V1` "What changes": same ids, same
   labels, same classes. The person recognises their approved picture.
2. Add one verdict line per judged object, after the block:
   `- verdict <d2 id>: <verdict>[, <note>]`.
3. Add what the PR built that the plan doesn't have, with its status class and
   `- verdict <id>: unplanned`.
4. Leave objects of later steps without a verdict, and say in the prose which
   steps are judged and which are not.
5. Check the decisions the person answered during planning and the plan's
   risks. Say in the prose which were honoured; one that was not is a drift
   finding.
6. Name the plan and the steps this PR covers in one line, and give each
   answered decision a line; the tab's Drift column shows them as its header
   and as "honoured" or "not honoured":
   `- plan: "<plan title>" v3, approved 2026-12-12, steps 2 and 3`
   `- decision D1 <the question, short>: honoured`
   `- decision D2 <the question, short>: not honoured, <what the PR does instead>`

| Verdict | Symbol | Means |
|---|---|---|
| `as planned` | ✓ | built as the plan says |
| `built differently` | ~ | built, but not as planned; the note says how |
| `missing` | ✗ | planned for a covered step and not in the PR |
| `unplanned` | + | in the PR, not in the plan |

The tab draws them as tags on the objects; you write the words (the symbol
alone also parses).

## Drift findings

Every `built differently`, `missing` and `unplanned` the person should hear
about becomes a finding with `- verdict:` in place of the triage fields:

```markdown
### F2: Order ids give every order its own counter
- anchor: line gateway/limiter/limiter.go:58
- object: gateway.limiter
- verdict: built differently, the plan counts per key; this counts per key and full URL path
`routeOf` uses the raw path, so `/orders/41` and `/orders/42` are counted
separately. Could we count per key only, as in the plan, or per route template?
```

Drift is a draft, like any finding: it is published only when the person keeps
it. Not all drift is bad. An unplanned improvement deserves a kind note and a
question ("shall we add it to the plan?"), not a complaint.

## Template

```d2
direction: down
<the plan's view, copied unchanged>
<extra>: <UnplannedThing> {class: [service; new]}
```
- verdict <id>: as planned
- verdict <id>: built differently, <how, in a few words>
- verdict <id>: missing
- verdict <extra>: unplanned

Title: the verdict in one claim. "Step 1 is built as planned, but counts per
path instead of per key", "Built as planned except retries and one unplanned
table".

## A good example

```d2
direction: down
client: API client {class: external}
gateway: gateway {
  class: [service; changed]
  limiter: RateLimiter {class: [service; new]}
  router: router {class: service}
  overrides: per-key overrides {class: [store; new]}
}
counters: redis {class: [store; changed]}
api: orders-api {
  class: service
  throttle: OrderThrottle {class: [service; removed]}
  handlers: OrderHandlers {class: service}
}
client -> gateway.limiter: sends request with API key
gateway.limiter -> counters: counts requests per key per minute {class: new}
gateway.limiter -> gateway.overrides: reads {class: new}
gateway.limiter -> gateway.router: passes requests under the limit {class: new}
gateway.router -> api.throttle: forwards order requests {class: removed}
gateway.router -> api.handlers: forwards every request {class: changed}
```
- verdict gateway.limiter: built differently, logs every request over the limit instead of once per key per minute
- verdict counters: as planned
- verdict (gateway.limiter -> counters)[0]: built differently, counts per key and URL path
- verdict gateway.overrides: unplanned

Why it works: it is the approved picture, so the person sees the drift in the
place they already know. OrderThrottle and the 429 path belong to steps 2 and
3; they carry no verdict and the prose says why. The one unplanned part is in
the picture with a `+`.

## A bad example

```d2
direction: right
limiter: RateLimiter {class: [service; new]}
counter: RedisCounter {class: [service; new]}
limiter -> counter: counts with {class: new}
```
- verdict limiter: as planned
- verdict counter: unplanned

What is wrong: it redraws the PR instead of the plan, so there is nothing to
compare with. RedisCounter is a detail of the planned "redis" counters, not an
unplanned part. And the steps that were not in this PR vanish without a word,
so the person can't tell "not yet" from "forgotten".

## Mistakes agents make

- Calling later-step parts `missing`. Check which steps this PR covers first.
- A verdict on every object, including neighbours the plan never changed. Judge
  what the covered steps build.
- Changing the plan's ids. The tab ties the view to the plan by them.
- Forgetting the decisions. A decision the person answered ("keep the old
  endpoint") that the PR ignores is the drift they care most about.
