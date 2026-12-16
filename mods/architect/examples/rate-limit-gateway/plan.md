# Rate limits move to the gateway

> Goal: one noisy API client can no longer slow down every other client of orders-api.

## Views
### What changes: Requests over the limit stop at the gateway
The limit is counted per API key, so internal batch jobs with their own key keep their throughput. OrderThrottle only protected one endpoint and counted in memory per pod, which is why it let bursts through.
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
  handlers: OrderHandlers {class: service}
}
client -> gateway.limiter: sends request with API key
gateway.limiter -> counters: counts requests per key per minute {class: new}
gateway.limiter -> gateway.router: passes requests under the limit {class: new}
gateway.router -> api.throttle: forwards order requests {class: removed}
gateway.router -> api.handlers: forwards every request {class: changed}
```

### What order: Log-only mode ships before any request is refused
A week in log-only mode shows which clients would be refused, before any of them is.
```d2
direction: down
a: PR A {s1: 1. RateLimiter logs, never refuses}
b: PR B {s2: 2. Refuse with 429 above the limit}
c: PR C {s3: 3. Remove OrderThrottle}
a.s1 -> b.s2: provides a week of real counts per key
b.s2 -> c.s3: makes the per-pod throttle redundant
```

## Steps
1. Add RateLimiter to the gateway in log-only mode
   - touches: gateway.limiter, counters, (gateway.limiter -> counters)[0]
   - pr: A
   Limit from `RATE_LIMIT_PER_MINUTE`, default 600. Log one line per key per minute over the limit.
2. Answer 429 with Retry-After above the limit
   - depends: 1
   - touches: gateway.limiter, gateway.(limiter -> router)[0]
   - pr: B
3. Remove OrderThrottle from orders-api
   - depends: 2
   - touches: api.throttle, (gateway.router -> api.throttle)[0], (gateway.router -> api.handlers)[0]
   - pr: C

## Risks
- A shared API key used by several integrations hits the limit together: the log-only week lists every key over the limit, and those get their own key before PR B ships.
- Redis is unavailable: RateLimiter lets requests through and logs, so an outage of the counter never blocks orders.
