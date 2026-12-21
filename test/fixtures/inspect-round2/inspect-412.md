# PR #412: Add status moments

> Base: main · Head: feature/status-moments · 6 files · round 2
> 3 commits since your review. Findings on the new code by the review-pr skill.

## Views

### Review vs actual: Two of four published comments are settled
```d2
alarm: alarm {
  listener: StatusListener {class: [service; changed]}
  retry: RetryPolicy {class: [service; new]}
  recorder: StatusMomentRecorder {class: [service; changed]}
  moment: StatusMoment {class: store}
  listener -> retry: hands failures to {class: new}
  listener -> recorder: records moments
  recorder -> moment: saves
}
notify: notify {
  handler: MomentHandler {class: service}
}
alarm.recorder -> notify.handler: publishes after commit {class: changed}
```
- verdict alarm.moment: not fixed, still in alarm/, only renamed
- verdict alarm.listener: fixed as stated
- verdict alarm.recorder: fixed differently, publishes after commit instead of in a transaction
- verdict notify.handler: disputed
- anchor alarm: module alarm/moment/StatusMoment.kt
- anchor alarm.retry: file alarm/listener/RetryPolicy.kt
- anchor alarm.listener: symbol alarm/listener/StatusListener.kt#onStatus
- anchor alarm.recorder: symbol alarm/moment/StatusMomentRecorder.kt#record
- anchor notify.handler: symbol notify/MomentHandler.kt#on
- files alarm: alarm/**, test/alarm/**

### Module map: Retries now go through a policy with a dead-letter store
```d2
alarm: alarm {
  listener: StatusListener {class: [service; changed]}
  retry: RetryPolicy {class: [service; new]}
  dead: DeadLetterStore {class: store}
  listener -> retry: hands failures to {class: new}
  retry -> dead: keeps lost changes {class: new}
}
```
- anchor alarm.retry: symbol alarm/listener/RetryPolicy.kt#onFailure
- anchor alarm.dead: file alarm/listener/RetryPolicy.kt

## Findings

### F1: RetryPolicy never retries the first attempt
- anchor: line alarm/listener/RetryPolicy.kt:5
- object: alarm.retry
- real: unsure, attempt starts at 0 in the listener but at 1 in the scheduler
- unfixed: one retry fewer than configured, or one more
- fix: ~2 lines
Is `attempt` zero-based here? The listener starts at 0 and the scheduler at 1, so `attempt >= maxRetries` is off by one on one of the two paths.

## Published

### C1: module alarm
- thread: PRRT_kwDOK8n1Ac5mQ1aA
- verdict: not fixed
- reply: Done in a3f9c1
- actual: still in alarm/, only the class was renamed
- anchor: module alarm/moment/StatusMoment.kt
> Belongs in element, not alarm. Status moments are a property of the element.

### C2: line alarm/listener/StatusListener.kt:41
- thread: PRRT_kwDOK8n1Ac5mQ1aB
- verdict: fixed as stated
- reply: Good catch, failures now go through RetryPolicy with a dead-letter store
- actual: RetryPolicy keeps the change in DeadLetterStore after the last attempt
- anchor: line alarm/listener/StatusListener.kt:41
> When the last retry fails, `onStatus` returns without recording the moment anywhere.

### C3: symbol notify/MomentHandler.kt#on
- thread: PRRT_kwDOK8n1Ac5mQ1aC
- verdict: disputed
- reply: The bus is async in production, so this is fine
- actual: EventBus is configured synchronously in tests and asynchronously in production
- anchor: symbol notify/MomentHandler.kt#on
> `on` sends the mail inside the subscriber. Should this hand off to the mail queue?

### C4: file alarm/moment/StatusMomentRecorder.kt
- thread: PRRT_kwDOK8n1Ac5mQ1aD
- verdict: fixed differently
- reply: Used publishAfterCommit instead of a transaction
- actual: the event is published after the commit, so a failed save no longer emits it
- anchor: file alarm/moment/StatusMomentRecorder.kt
Written on GitHub directly, not from the tab.
> Saving and publishing should be one transaction, or a failed save still emits the event.
