# PR #214: Count requests per API key in the gateway (log-only)

> Base: main · Head: feature/rate-limiter-log-only · commit 89b87ae7ee0c6bdba4dcff911b4c445a392b604a · 7 files · round 1
> No reviewer skill is named in your preferences, so these findings come from my own review. Built from the approved plan "Rate limits move to the gateway", step 1 of 3.

## Views

### Module map: A new RateLimiter counts every request before the router
The limiter wraps the router in `main.go` and only logs; nothing is refused yet. Limits come from `deploy/gateway.yaml`, not from an environment variable.

```d2
direction: down
gateway: gateway {
  main: main.go {class: [service; changed]}
  limiter: RateLimiter {class: [service; new]}
  counter: RedisCounter {class: [service; new]}
  router: Router {class: service}
  main -> limiter: wraps the router in {class: new}
  limiter -> counter: counts with {class: new}
  limiter -> router: passes on {class: new}
}
cfg: deploy/gateway.yaml {class: [store; changed]}
counters: redis {class: [store; changed]}
gateway.counter -> counters: INCR, then EXPIRE {class: new}
gateway.main -> cfg: reads limits and overrides from {class: changed}
```
- anchor gateway: module gateway/limiter/limiter.go
- anchor gateway.main: file gateway/main.go
- anchor gateway.limiter: symbol gateway/limiter/limiter.go#RateLimiter
- anchor gateway.counter: symbol gateway/limiter/redis_counter.go#RedisCounter
- anchor cfg: file deploy/gateway.yaml
- files gateway: gateway/**, go.mod

### How it flows: Every request is counted, then passed on whatever the count
```d2
shape: sequence-diagram
client: API client {class: external}
limiter: RateLimiter
counter: RedisCounter
counters: redis {class: store}
router: Router
client -> limiter: GET /orders/42 with X-Api-Key
limiter -> counter: Incr("k1:GET /orders/42")
counter -> counters: INCR rl:k1:GET /orders/42:29
counters -> counter: 601
limiter -> limiter: logs "over limit", once per request
limiter -> router: passes the request on
```
- anchor limiter: symbol gateway/limiter/limiter.go#Wrap
- anchor counter: symbol gateway/limiter/redis_counter.go#Incr

### Plan vs actual: Step 1 is built as planned, but counts per path instead of per key
The plan's own "What changes" view, judged for step 1 only: refusing with 429 (step 2) and removing OrderThrottle (step 3) are later PRs, so they carry no verdict. The plan's risk "Redis is unavailable" is honoured: the limiter lets the request through and logs.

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
- plan: "Rate limits move to the gateway" v2, approved 2026-12-12, step 1 of 3
- verdict gateway.limiter: built differently, logs every request over the limit instead of once per key per minute
- verdict counters: as planned
- verdict (gateway.limiter -> counters)[0]: built differently, counts per key and URL path
- verdict gateway.overrides: unplanned
- anchor gateway.limiter: symbol gateway/limiter/limiter.go#RateLimiter
- anchor gateway.overrides: symbol gateway/config/config.go#Limits

## Findings

### F1: A counter can outlive its window for good
- anchor: line gateway/limiter/redis_counter.go:28
- object: gateway.counter
- real: yes, EXPIRE is a second call whose error is dropped; a restart or a Redis hiccup between INCR and EXPIRE leaves a key with no TTL
- unfixed: keys without a TTL pile up in Redis, one per key, path and minute, until memory runs out
- fix: ~6 lines
If the pod stops or Redis blips between `INCR` and `EXPIRE`, this bucket never expires, and its error is ignored. Could both go in one pipeline (`TxPipelined`), or use `SET NX EX` before `INCR`?

### F2: Order ids give every order its own counter
- anchor: line gateway/limiter/limiter.go:58
- object: (gateway.limiter -> counters)[0]
- verdict: built differently, the plan counts per key; this counts per key and full URL path
`routeOf` uses the raw path, so `/orders/41` and `/orders/42` are counted separately. A client that walks through order ids never reaches the limit, which is the client the plan is about. Could we count per key only, as in the plan, or per route template?

### F3: Every request over the limit writes a log line
- anchor: line gateway/limiter/limiter.go:44
- object: gateway.limiter
- verdict: built differently, step 1 says one line per key per minute
The plan logs one line per key per minute over the limit. This logs every request, so the noisy client we are looking for writes thousands of lines a minute. Could it log only when the count first passes the limit (`count == limit + 1`)?

### F4: Requests without an API key share one counter
- anchor: line gateway/limiter/limiter.go:36
- object: gateway.limiter
- real: unsure, the gateway has no auth step of its own; whether orders-api and catalog-api accept requests without a key is not in this diff
- unfixed: if keyless requests get through, every anonymous client counts against one shared bucket, and step 2 would refuse all of them together
- fix: ~4 lines
A request without `X-Api-Key` is counted under an empty key. Do keyless requests reach the upstreams? If so, should they be counted per client IP instead?

### F5: Per-key overrides were not in the plan
- anchor: symbol gateway/config/config.go#Limits
- object: gateway.overrides
- verdict: unplanned
Nice addition: the nightly batch gets its own limit. It isn't in the plan, though. Shall we add it there, so step 2 refuses with the override too?

### F6: A Redis outage blocks every request
- anchor: line gateway/limiter/limiter.go:39
- object: gateway.limiter
- real: no, Wrap logs the counter error and passes the request on (lines 38-41)
- unfixed: nothing; the limiter fails open as the plan's risk section asks
- fix: 0 lines
When Redis is down, `Incr` fails. Does the request still go through?
