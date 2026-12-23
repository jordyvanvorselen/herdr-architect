# PR #1342: Move payments out of checkout into their own app

> Base: main · Head: feature/payments-app · commit 449efd58ae9580632b34d094899c2b61db6ff863 · 40 files · round 1
> Findings by the security-review and django-review skills, as your preferences ask. 15 files are set aside: the regenerated Stripe client and three migrations; they are listed under their box.

## Views

### Module map: Payments leave checkout and report back through signals
Six files move from checkout to payments; three of them change on the way. Checkout no longer calls orders after a payment: payments sends a signal and orders and notifications listen.

```d2
direction: down
shop: "shop\n2 files · +2 −0\nsettings, urls" {class: [service; changed]}
checkout: "checkout\n4 files + 1 test · +7 −49\n3 changed · 1 removed" {class: [service; changed]}
payments: "payments\n11 files + 3 tests · +62 −5\n5 new · 6 moved in" {class: [service; new]}
orders: "orders\n2 files + 1 test · +25 −0\n1 new · 1 changed" {class: [service; changed]}
notifications: "notifications\n1 file · +6 −0\n1 changed" {class: [service; changed]}
aside: "Set aside\n15 files\nStripe client (generated), migrations" {style.stroke-dash: 4}
shop -> payments: installs the app and its webhook URL {class: new}
checkout -> payments: moved 6 files {class: changed}
checkout -> payments: starts a payment through PaymentService {class: new}
payments -> orders: signals captured and failed payments {class: new}
payments -> notifications: signals captured payments {class: new}
```
- anchor shop: module shop/settings.py
- anchor checkout: module checkout/services.py
- anchor payments: module payments/apps.py
- anchor orders: module orders/receivers.py
- anchor notifications: module notifications/receivers.py
- files shop: shop/**
- files checkout: checkout/**, tests/checkout/**
- files payments: payments/**, tests/payments/**
- files orders: orders/**, tests/orders/**
- files notifications: notifications/**
- aside aside: clients/stripe/**, **/migrations/**

### Module map › payments: The webhook now owns the payment outcome and announces it
`StripeWebhookView` moved from checkout and was rewritten: it updates the intent and sends a signal instead of calling `CheckoutService`.

```d2
direction: down
stripe: Stripe {class: external}
payments: payments {
  service: PaymentService {class: [service; changed]}
  webhook: StripeWebhookView {class: [service; changed]}
  intent: PaymentIntent {class: [store; changed]}
  events: payments.events {class: [queue; new]}
  moved: "+ moved unchanged: gateway.py, money.py, models/__init__.py\n+ Refund moved, keeps table checkout_refund" {shape: text}
  service -> intent: creates
  webhook -> intent: marks captured or failed {class: changed}
  webhook -> events: sends a signal {class: new}
}
payments.service -> stripe: creates the payment intent
stripe -> payments.webhook: posts payment_intent events
```
- anchor payments.service: symbol payments/services.py#PaymentService
- anchor payments.webhook: symbol payments/webhooks.py#StripeWebhookView
- anchor payments.intent: file payments/models/payment_intent.py
- anchor payments.events: file payments/events.py
- anchor payments.moved: file payments/gateway.py
- files payments.moved: payments/gateway.py, payments/money.py, payments/models/__init__.py, payments/models/refund.py

### Events: Two signals replace the direct calls, but nobody releases stock on failure
Before, `CheckoutService.handle_failure` released the reserved stock and marked the order. Now `payment_failed` only reaches orders.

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
- anchor payments.webhook: symbol payments/webhooks.py#StripeWebhookView
- anchor payments.captured: file payments/events.py
- anchor orders: symbol orders/receivers.py#mark_order_paid
- anchor mail: symbol notifications/receivers.py#mail_receipt
- anchor checkout: line checkout/services.py:L19

## Findings

### F1: The receipt mail crashes on intent.order
- anchor: line notifications/receivers.py:16
- object: mail
- real: yes, PaymentIntent has an order_id column and no order relation, so intent.order raises AttributeError inside the webhook
- unfixed: every succeeded payment answers Stripe with a 500; Stripe retries for three days and the customer gets no receipt
- fix: ~3 lines
`PaymentIntent` only has `order_id`, so `intent.order` raises here, inside the webhook request. Could this load the order by `intent.order_id`?

### F2: A failed payment no longer releases the reserved stock
- anchor: line checkout/services.py:L20
- object: checkout
- real: yes, handle_failure was deleted and no receiver of payment_failed calls release_reservation
- unfixed: stock of every failed payment stays reserved until someone frees it by hand
- fix: ~8 lines
`handle_failure` used to call `release_reservation`. Nothing listens for `payment_failed` to do that now. Should inventory get a receiver for it, next to the one in orders?

### F3: A retried webhook sends the signal again
- anchor: line payments/webhooks.py:18
- object: payments.webhook
- real: yes, Stripe delivers events at least once and the view does not check whether the intent is already captured
- unfixed: a retry after a timeout mails a second receipt and marks the order paid twice
- fix: ~4 lines
Stripe can deliver the same event twice. Could this return early when `intent.status` is already `captured` or `failed`, so receivers run once?

### F4: payments' first migration does not wait for checkout's
- anchor: line payments/migrations/0001_initial.py:6
- object: aside
- real: unsure, it depends on whether another app's migration has a foreign key to checkout.PaymentIntent; none is in this diff
- unfixed: if one does, `migrate` on a fresh database can fail on a missing model
- fix: ~1 line
Should `0001_initial` depend on `("checkout", "0014_move_payments_out")`? Then the state hand-over always happens in the same order.

### F5: checkout and payments import each other
- anchor: file payments/services.py
- object: payments
- real: no, payments imports nothing from checkout; only checkout/views.py imports payments.services
- unfixed: nothing
- fix: 0 lines
Moving PaymentService may have left an import cycle between checkout and payments.
