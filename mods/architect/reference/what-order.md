# What order

The question: **in which order is this built, and in which pull requests?**

A dependency graph of the plan's steps, grouped by PR. It mirrors the Steps
section, so the person sees at a glance what lands first and what can go in
parallel.

## Use it when

- The plan has more than one step. Always, then.

## Don't use it for

- A one-step plan. The Steps section says it all.
- Runtime order (calls, messages): that is a flow view.

## Template

```d2
direction: down
a: PR A {
  s1: 1. <short step title>
  s2: 2. <short step title>
}
b: PR B {s3: 3. <short step title>}
a.s1 -> a.s2: <what step 1 gives step 2>
a.s2 -> b.s3: <what step 2 gives step 3>
```

- One container per PR, named as in the steps' `pr:` lines; one shape per
  step, its label starting with the step number.
- Ids `s1`, `s2`, ... match the step numbers, so they stay stable when titles
  change.
- Every arrow is a `depends` line from the Steps section, drawn from the step
  that is needed to the step that needs it. The label says what the earlier step
  provides: "provides the table to insert into", never "then".
- No status classes: every step is new work, so marking them adds nothing.

## A good example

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

Why it works: the person sees that PR B and step 4 can proceed in parallel
after PR A, and that the user-visible change ships last. Each arrow says why the
order matters.

## A bad example

```d2
direction: right
s1: Database
s2: Worker
s3: Email
s4: API
s5: Frontend
s1 -> s2: then
s2 -> s3: then
s3 -> s4: then
s4 -> s5: then
```

What is wrong: a straight chain hides that steps 2 and 4 are independent. "then"
says nothing about the dependency. There are no PRs, and the labels name
components, not steps.

## Mistakes agents make

- A graph that disagrees with the Steps section. Draw the `depends` lines, all
  of them, and nothing else.
- One PR per step by habit. Group steps that only make sense together; split
  where a PR can be reviewed and shipped alone.
- Steps too big to review ("Build the worker"). If a step needs more than one
  PR, it is two steps.
- The risky step last. Put what proves the design (a log-only mode, a shadow
  read) early, so a wrong plan is found before the expensive steps.
