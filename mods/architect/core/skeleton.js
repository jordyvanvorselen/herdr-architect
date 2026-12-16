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
