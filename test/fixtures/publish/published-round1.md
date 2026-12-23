# Published review of PR #412

> Repository: acme/alarms · Rounds: 1

Written by the Inspection tab after each publish. Comments are as posted; the thread ids are GitHub's.

## Reviews

- round 1: comment · commit a3f9c1d · https://github.com/acme/alarms/pull/412#pullrequestreview-1 · 2026-12-19T10:00:00Z

## Comments

### C1: module alarm
- thread: PRRT_kwDOK8n1Ac5mQ1aA
- anchor: module alarm/moment/StatusMoment.kt
- object: alarm
- round: 1
- author: yours
- placement: file alarm/moment/StatusMoment.kt
- source: comment
> Belongs in element, not alarm. Status moments are a property of the element.

### C2: line alarm/listener/StatusListener.kt:41
- thread: PRRT_kwDOK8n1Ac5mQ1aB
- anchor: line alarm/listener/StatusListener.kt:41
- object: alarm.listener
- round: 1
- author: AI
- placement: line alarm/listener/StatusListener.kt:41
- source: F1
> When the last retry fails, `onStatus` returns without recording the moment anywhere.

### C3: symbol notify/MomentHandler.kt#on
- thread: PRRT_kwDOK8n1Ac5mQ1aC
- anchor: symbol notify/MomentHandler.kt#on
- object: notify.handler
- round: 1
- author: AI
- placement: line notify/MomentHandler.kt:12
- source: F3, edited
> `on` sends the mail inside the subscriber. Should this hand off to the mail queue?
