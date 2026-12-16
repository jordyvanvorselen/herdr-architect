# CSV export runs in the background

> Goal: account owners can export any number of orders without the request timing out.

## Decisions
### D1: Where do export jobs wait for a worker?
- (recommended) An `export_jobs` table in Postgres, claimed with `FOR UPDATE SKIP LOCKED`: no new infrastructure; the worker polls every 2 seconds.
- A Redis stream: picks jobs up within milliseconds, but job state lives outside the database and needs its own retention rule.
- A managed queue (SQS): scales furthest, but adds a cloud dependency and an emulator for local development.
Exports take minutes, so 2 seconds of pickup delay does not matter here.

### D2: How does the account owner get the finished file?
- (recommended) An email with a signed link, valid for 24 hours: works after they leave the page; depends on the email provider.
- A Downloads page that lists their recent exports: no email, but they have to come back and look.

## Views
### What changes: Export moves out of the request path
Today `ExportController` streams every order row inside the HTTP request, which times out above roughly 200,000 rows.
```d2
direction: down
owner: Account owner {class: person}
web: web-app {class: [service; changed]}
api: ExportController {class: [service; changed]}
jobs: export_jobs {class: [queue; new]}
worker: export-worker {class: [service; new]}
db: postgres {class: store}
files: exports bucket {class: [store; new]}
mail: email provider {class: external}
owner -> web: clicks Export CSV
web -> api: POST /exports {class: changed}
api -> jobs: inserts pending job {class: new}
api -> db: streams every order row {class: removed}
jobs -> worker: feeds pending jobs to {class: new}
worker -> db: reads orders 5,000 at a time {class: new}
worker -> files: uploads the CSV {class: new}
worker -> mail: sends download link {class: new}
```

### How it flows: The request returns before the file exists
The happy path. A crashed worker is covered in Risks.
```d2
shape: sequence-diagram
owner: Account owner {class: person}
api: ExportController {class: [service; changed]}
jobs: export_jobs {class: [queue; new]}
worker: export-worker {class: [service; new]}
files: exports bucket {class: [store; new]}
mail: email provider {class: external}
owner -> api: POST /exports
api -> jobs: inserts pending job {class: new}
api -> owner: answers 202 with job id {class: changed}
worker -> jobs: claims job with SKIP LOCKED {class: new}
worker -> files: uploads orders-<id>.csv {class: new}
worker -> jobs: marks job done {class: new}
worker -> mail: sends signed link {class: new}
mail -> owner: delivers email {class: new}
```

### What data: One new table holds export jobs
```d2
direction: right
jobs: export_jobs {
  shape: sql-table
  class: new
  id: uuid {constraint: primary-key}
  account_id: uuid {constraint: foreign-key}
  status: text
  attempts: int
  file_key: text
  created_at: timestamptz
}
accounts: {
  shape: sql-table
  id: uuid {constraint: primary-key}
  owner_email: text
}
jobs.account_id -> accounts.id: belongs to {class: new}
```

### What order: The worker ships before the endpoint uses it
```d2
direction: down
a: PR A {s1: 1. export_jobs table}
b: PR B {
  s2: 2. export-worker
  s3: 3. Download link email
}
c: PR C {
  s4: 4. POST /exports queues a job
  s5: 5. web-app message, old path removed
}
a.s1 -> b.s2: provides the table to claim from
a.s1 -> c.s4: provides the table to insert into
b.s2 -> b.s3: produces the file to link to
b.s3 -> c.s5: lets the page promise an email
c.s4 -> c.s5: makes the streaming path unused
```

## Steps
1. Add the export_jobs table and ExportJobRepository
   - touches: jobs
   - pr: A
2. Add export-worker: claim a job, page through orders, upload the CSV
   - depends: 1
   - touches: worker, files, (jobs -> worker)[0], (worker -> db)[0], (worker -> files)[0]
   - pr: B
   Retries a job three times, then marks it failed.
3. Email the signed download link when a job is done
   - depends: 2
   - touches: mail, (worker -> mail)[0]
   - pr: B
4. Make POST /exports insert a job and answer 202
   - depends: 1
   - touches: api, (api -> jobs)[0]
   - pr: C
5. Show "We will email you the file" in web-app and delete the streaming path
   - depends: 3, 4
   - touches: web, (api -> db)[0]
   - pr: C

## Risks
- A worker crashes halfway through a job: the claim holds a 10-minute lease, after which another worker retries the job from the start.
- Exports pile up in the bucket: a lifecycle rule deletes objects after 7 days, longer than the 24-hour link.
