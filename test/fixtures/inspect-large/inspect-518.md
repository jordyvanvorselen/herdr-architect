# PR #518: Move status logic from element into alarm

> Base: main · Head: feature/alarm-status-moments · 56 files · round 1
> Findings by the review-pr skill. 15 generated and migration files are set aside; they are listed under their box.

## Views

### Module map: Status logic moves from element into alarm
```d2
alarm: "alarm\n15 files + 8 tests · +120 −8\n9 new · 1 changed · 5 moved" {class: [service; changed]}
element: "element\n9 files · +0 −27\n6 removed · 3 changed" {class: [service; changed]}
notify: "notify\n6 files + 3 tests · +31 −0\n6 new" {class: [service; new]}
aside: "Set aside\n15 files\ngenerated code, migrations" {style.stroke-dash: 4}
element -> alarm: moved 6 files {class: changed}
alarm -> notify: publishes StatusMomentRecorded {class: new}
```
- anchor alarm: module alarm/moment/StatusMoment.kt
- anchor element: module element/Element.kt
- anchor notify: module notify/MomentHandler.kt
- files alarm: alarm/**, test/alarm/**
- files element: element/**
- files notify: notify/**, test/notify/**
- aside aside: generated/**, db/migrations/**

### Module map › alarm: Moments get their own package next to the listener
```d2
moment: alarm.moment {
  status: StatusMoment {class: [store; new]}
  recorder: StatusMomentRecorder {class: [service; new]}
  recorder -> status: saves {class: new}
}
events: alarm.events {
  recorded: StatusMomentRecorded {class: [queue; new]}
}
listener: alarm.listener {
  status: StatusListener {class: [service; changed]}
  moved: "+ 5 moved from element" {shape: text}
}
listener.status -> moment.recorder: records moments {class: new}
moment.recorder -> events.recorded: publishes {class: new}
```
- anchor moment: module alarm/moment/StatusMoment.kt
- anchor moment.status: file alarm/moment/StatusMoment.kt
- anchor moment.recorder: symbol alarm/moment/StatusMomentRecorder.kt#record
- anchor events.recorded: file alarm/moment/StatusMomentRecorded.kt
- anchor listener.status: symbol alarm/listener/StatusListener.kt#onStatus
- files moment: alarm/moment/**
- files listener: alarm/listener/**

## Findings

### F1: The recorder publishes before the save commits
- anchor: line alarm/moment/StatusMomentRecorder.kt:6
- object: alarm
- real: yes, publish runs inside the transaction that may still roll back
- unfixed: notify mails about moments that were never stored
- fix: ~4 lines
`events.publish` runs before the transaction commits. If the save rolls back, notify has already mailed. Could this publish after commit?

### F2: Listener drops the change after the last retry
- anchor: line alarm/listener/StatusListener.kt:41
- object: alarm
- real: yes, the early return skips the dead-letter path
- unfixed: a status change is lost after maxRetries failed deliveries
- fix: ~15 lines
When the last retry fails, `onStatus` returns without keeping the change anywhere.

### F3: Element still imports the removed LegacyStatus
- anchor: file element/Element.kt
- object: element
- real: no, the import was removed in the same hunk
- unfixed: nothing
- fix: 0 lines
Element.kt may still import LegacyStatus.
