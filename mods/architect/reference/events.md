# Events

The question: **which events does this pull request add, change or stop
sending, who sends them, and who listens?**

A PR that moves work onto events changes who depends on whom without a single
import showing it. This view makes that visible: senders on one side, events in
the middle, listeners on the other.

## Use it when

- The PR adds, changes or removes an event, a signal, a message type, a topic
  or a listener.
- Direct calls are replaced by events (or the reverse). Draw the old call as
  `removed` next to the event that replaces it.

## Don't use it for

- One request path in time order: that is a flow view (`how-it-flows.md`).
- Every event in the system. Show the events this PR touches and their
  listeners, including listeners the PR doesn't change: those are the ones
  that break quietly.

## Template

```d2
direction: right
<sender>: <ClassName> {class: [service; changed]}
<event>: <EventName as in the code> {class: [queue; new]}
<listener>: <module.Listener> {class: [service; new]}
<old>: <Caller.method> {class: [service; removed]}
<sender> -> <event>: <publishes when …> {class: new}
<event> -> <listener>: <handler name or verb phrase> {class: new}
<old> -> <listener>: <what the old direct call did> {class: removed}
```

- An event is a `queue`: it holds work in order, whatever the transport
  (in-process signal, Kafka topic, outbox table).
- Name the event and the handlers as the code does: `payment_captured`,
  `mark_order_paid`.
- Search the whole codebase for listeners, not only the diff. An unchanged
  listener of a changed event belongs in the view, without a status class.

## A good example

```d2
direction: right
payments: payments {
  webhook: StripeWebhookView {class: [service; changed]}
  captured: payment_captured {class: [queue; new]}
  failed: payment_failed {class: [queue; new]}
  webhook -> captured: sends when the payment succeeds {class: new}
  webhook -> failed: sends when the payment fails {class: new}
}
orders: orders.receivers {class: [service; new]}
mail: notifications.mail_receipt {class: [service; new]}
inventory: inventory.release_reservation {class: service}
checkout: CheckoutService.handle_failure {class: [service; removed]}
payments.captured -> orders: mark_order_paid {class: new}
payments.captured -> mail: mails a receipt {class: new}
payments.failed -> orders: mark_payment_failed {class: new}
checkout -> inventory: releases the reserved stock {class: removed}
```

Why it works: the removed call to `release_reservation` has no replacement
listener, and the picture shows that gap before anyone reads the code. The
title says it: "Two signals replace the direct calls, but nobody releases
stock on failure". The finding that explains it is badged on the box.

## A bad example

```d2
direction: down
payments: payments {class: [service; changed]}
orders: orders {class: [service; changed]}
notifications: notifications {class: [service; changed]}
payments -> orders: events {class: new}
payments -> notifications: events {class: new}
```

What is wrong: the events are hidden in arrow labels, so the person can't see
which event goes where or comment on one. "events" says nothing about what
happens. It repeats the module map instead of answering the events question.

## Mistakes agents make

- Leaving out what stopped happening. When events replace direct calls, draw
  each old call as `removed` and check that every one of them has a listener
  now.
- Missing the transaction boundary. When it matters whether an event is sent
  before or after the commit, say so in the arrow label ("sends after commit")
  and raise a finding when it is wrong.
- Drawing one box per event class in a PR that adds twenty. Group them by
  topic or sender, and keep to 9 boxes.
