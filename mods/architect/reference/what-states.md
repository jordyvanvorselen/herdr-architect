# What states

The question: **which statuses can a thing have, and what moves it between
them?**

A state diagram: each shape is a status, each arrow a transition labelled with
what triggers it.

## Use it when

- Status logic changes: a new status, a new transition, a status that goes
  away, a different trigger.
- A failure path matters: what happens to a job when a worker dies, to an
  order when payment times out.

## Don't use it for

- Statuses that don't change. A diagram of today's lifecycle with nothing
  marked is noise.
- Calls between services: that is a flow view.

## Template

```d2
direction: right
pending: pending
running: running
done: done
failed: failed {class: new}
pending -> running: <trigger, from the source state's side>
running -> done: <trigger>
running -> failed: <trigger> {class: new}
```

- Name states exactly as the code stores them (`pending`, not "Pending job").
- No kind class: a state is not a service or a store. Use status classes only.
- Label each transition with what causes it: "worker claims job",
  "third attempt fails", "lease expires".

## A good example

```d2
direction: right
pending: pending
running: running
done: done
failed: failed {class: new}
pending -> running: worker claims job
running -> done: upload succeeds
running -> pending: lease expires after 10 minutes {class: new}
running -> failed: third attempt fails {class: new}
```

Why it works: the two new transitions are the whole point (what happens when a
worker dies, and when a job can never succeed), and they stand out against the
unchanged happy path.

## A bad example

```d2
direction: right
a: Created
b: Processing
c: Finished
d: Error
a -> b: next
b -> c: next
b -> d: error
d -> b: retry
```

What is wrong: names that don't match the stored values, "next" as a trigger,
and no status classes, so the person can't tell what this plan changes. "retry"
hides who retries and when.

## Mistakes agents make

- Mixing states and actions ("sending email" as a state). A state is a stored
  value; an action is a transition label.
- Leaving out the terminal states. The person wants to see where things end.
- Drawing every transition of a large lifecycle. Show the states the plan
  touches and their direct neighbours.
