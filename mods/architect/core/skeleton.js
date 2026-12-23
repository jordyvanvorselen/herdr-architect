// The plan written by `architect init`.

export function skeletonPlan(title = "Plan title") {
  return `# ${title}

> Goal: Say in one sentence what this change achieves for its users.

## Decisions

### D1: Which question must the person answer before you start?
- (recommended) The option you recommend
- The alternative

## Views

### What changes: The worker takes the slow part out of the request
\`\`\`d2
api: API {class: [service; changed]}
worker: Worker {class: [service; new]}
db: Database {class: store}
api -> worker: enqueues the job {class: new}
worker -> db: writes the result {class: new}
\`\`\`

## Steps

1. Add the worker
   - touches: worker
   - pr: A
2. Let the API enqueue jobs
   - depends: 1
   - touches: api
   - pr: B

## Risks
- Name what could go wrong and how you will notice.
`;
}

/** The inspection written by `architect init --inspect <pr>`. */
export function skeletonInspection(pr, title = "PR title") {
  return `# PR #${pr}: ${title}

> Base: main · Head: feature-branch · commit <full sha: gh pr view ${pr} --json headRefOid> · 2 files · round 1
> Findings by: name the reviewer skill you ran, or say that none was named.

## Views

### Module map: Name the claim the module map makes about this PR
\`\`\`d2
orders: orders {
  service: OrderService {class: [service; changed]}
  events: OrderPlaced {class: [queue; new]}
  service -> events: publishes {class: new}
}
\`\`\`
- anchor orders: module src/orders/OrderService.kt
- anchor orders.service: symbol src/orders/OrderService.kt#placeOrder
- anchor orders.events: file src/orders/OrderPlaced.kt

## Findings

### F1: Say what is wrong in a few words
- anchor: line src/orders/OrderService.kt:42
- object: orders.service
- real: unsure, one line of evidence for or against
- unfixed: one sentence on what happens when it stays
- fix: ~5 lines
The comment as it would be published on GitHub.
`;
}
