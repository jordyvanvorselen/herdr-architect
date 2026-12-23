# PR #412: Add status moments

> Base: main · Head: feature/status-moments · 5 files · round 1
> Findings by the review-pr skill, triaged by the agent.

## Views

### Module map: Status changes become recorded moments inside alarm
The listener now records a moment for every status change; notify reacts to the event instead of being called.

```d2
alarm: alarm {
  listener: StatusListener {class: [service; changed]}
  recorder: StatusMomentRecorder {class: [service; new]}
  moment: StatusMoment {class: [store; new]}
  listener -> recorder: records moments {class: new}
  recorder -> moment: saves {class: new}
}
notify: notify {
  handler: MomentHandler {class: [service; new]}
}
alarm.recorder -> notify.handler: publishes StatusMomentRecorded {class: new}
```
- anchor alarm: module alarm/moment/StatusMoment.kt
- anchor alarm.listener: symbol alarm/listener/StatusListener.kt#onStatus
- anchor alarm.recorder: symbol alarm/moment/StatusMomentRecorder.kt#record
- anchor alarm.moment: file alarm/moment/StatusMoment.kt
- anchor notify: module notify/MomentHandler.kt
- anchor notify.handler: symbol notify/MomentHandler.kt#on
- files alarm: alarm/**, test/alarm/**

### How it flows: A status change is recorded before anyone is told
```d2
shape: sequence-diagram
listener: StatusListener
recorder: StatusMomentRecorder
handler: MomentHandler
listener -> recorder: record(moment)
recorder -> handler: StatusMomentRecorded
handler -> handler: mails the operator
```
- anchor listener: symbol alarm/listener/StatusListener.kt#onStatus
- anchor handler: file notify/MomentHandler.kt

## Findings

### F1: Listener drops the change after the last retry
- anchor: line alarm/listener/StatusListener.kt:41
- object: alarm.listener
- real: yes, the early return skips both the retry and any dead-letter handling
- unfixed: a status change is lost for good after maxRetries failed deliveries
- fix: ~15 lines
When the last retry fails, `onStatus` returns without recording the moment anywhere. Could this go to a dead-letter store, so an operator can see what was lost?

### F2: StatusMoment has no equals
- anchor: file alarm/moment/StatusMoment.kt
- object: alarm.moment
- real: no, a Kotlin data class generates equals and hashCode
- unfixed: nothing; the generated equals is correct
- fix: 0 lines
StatusMoment is compared in the recorder but defines no equals.

### F3: Mail is sent on the event thread
- anchor: symbol notify/MomentHandler.kt#on
- object: notify.handler
- real: unsure, depends on whether the EventBus dispatches asynchronously
- unfixed: a slow mail server would delay every later status event
- fix: ~5 lines
`on` sends the mail inside the subscriber. If the bus is synchronous, a slow mail server holds up the listener. Should this hand off to the mail queue?
