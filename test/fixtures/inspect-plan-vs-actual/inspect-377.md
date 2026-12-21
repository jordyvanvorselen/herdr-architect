# PR #377: Export installation events as CSV

> Base: main · Head: feature/csv-export · 6 files · round 1
> Built from the approved plan "CSV export of installation events", v3, steps 1 to 3. Findings by the review-pr skill.

## Views

### Module map: The export lives in its own package beside the API
```d2
export: export {
  api: ExportApi {class: [service; changed]}
  worker: ExportWorker {class: [service; new]}
  jobs: ExportJobs {class: [queue; new]}
  api -> jobs: enqueues export {class: new}
  jobs -> worker: next job {class: new}
}
db: migrations {class: [store; new]}
export.worker -> db: writes export rows {class: new}
```
- anchor export: module src/export/ExportWorker.kt
- anchor export.api: symbol src/export/ExportApi.kt#requestExport
- anchor export.worker: symbol src/export/ExportWorker.kt#poll
- anchor export.jobs: file src/export/ExportJobs.kt
- files export: src/export/**, test/export/**
- aside db: db/migrations/**

### Plan vs actual: Built as planned except retries and one unplanned table
The plan's "What changes" view, judged for steps 1 to 3. File storage belongs to step 4 and is not judged.

```d2
backend: Backend {
  api: Public API {class: [service; changed]}
  jobs: Export job queue {class: [queue; new]}
  worker: Export worker {class: [service; new]}
  retry: Retry scheduler {class: [service; new]}
  api -> jobs: enqueues export {class: new}
  jobs -> worker: delivers job {class: new}
}
audit: status_moment_audit {class: [store; new]}
backend.worker -> audit: writes audit rows {class: new}
```
- verdict backend.api: as planned
- verdict backend.jobs: as planned
- verdict backend.worker: built differently, polls every 5 s instead of being pushed jobs
- verdict backend.retry: missing
- verdict audit: unplanned
- verdict (backend.api -> backend.jobs)[0]: as planned
- anchor backend.api: symbol src/export/ExportApi.kt#requestExport
- anchor backend.worker: symbol src/export/ExportWorker.kt#poll
- anchor audit: file db/migrations/V13__export_audit.sql

## Findings

### F1: Retry scheduler is missing
- anchor: module src/export/ExportWorker.kt
- object: backend.retry
- verdict: missing, planned in step 3 and not in this PR
The plan's step 3 adds a retry scheduler for failed exports. This PR has none, so a failed upload leaves the job unfinished. Is it coming in a follow-up PR?

### F2: The worker polls instead of being pushed jobs
- anchor: symbol src/export/ExportWorker.kt#poll
- object: backend.worker
- verdict: built differently, a 5 s poll instead of the queue delivering jobs
The plan had the queue deliver jobs to the worker. Polling every 5 seconds works but adds up to 5 s latency per export. Was that on purpose?

### F3: status_moment_audit was not planned
- anchor: file db/migrations/V13__export_audit.sql
- object: audit
- verdict: unplanned
This table is not in the plan. What reads it, and who cleans it up?

### F4: The legacy CSV endpoint is removed before users switched
- anchor: line src/export/ExportApi.kt:L23
- object: export.api
- real: yes, D2 in the plan keeps the old endpoint until operators switch
- unfixed: scripts that download events.csv break on deploy
- fix: ~3 lines
The plan's decision D2 keeps the old endpoint for now. This removes it in the same PR. Can it stay until the nightly mail is removed?
