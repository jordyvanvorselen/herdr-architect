# PR #88: Let users mute a notification channel

> Base: main · Head: feature/mute-channels · commit b4cee90a19434eee09c28c3dc159a48a04338a06 · 9 files · round 2
> 3 commits since your review (a4c21e0, 7d19b2f, e05c3aa). Findings on the new code by the code-review skill, as your preferences ask.

## Views

### Review vs actual: Two of five comments are settled; the rename and the Channel type are not
Each box carries the verdict on the comment about it. The author disputes moving the preferences to accounts.

```d2
direction: down
notifications: notifications {
  class: [service; changed]
  dispatcher: Dispatcher {class: [service; changed]}
  store: PreferenceStore {class: [store; new]}
  rule: MuteRule {class: [service; new]}
  dispatcher -> store: asks isMuted before queueing {class: new}
  store -> rule: builds from the user row {class: new}
}
accounts: accounts.AccountSettings {class: service}
column: users.muted_channels {class: [store; new]}
backfill: backfill-muted-channels.ts {class: [service; new]}
notifications.store -> column: reads and writes {class: new}
backfill -> column: fills existing rows with [] {class: new}
```
- verdict notifications: disputed, the author keeps preferences next to delivery
- verdict notifications.dispatcher: fixed as stated
- verdict column: fixed differently, a backfill script instead of a column default
- verdict notifications.rule: not fixed, only the file was renamed
- verdict notifications.store: not fixed, isMuted still takes a string
- anchor notifications: module src/notifications/preferences/preference-store.ts
- anchor notifications.dispatcher: symbol src/notifications/dispatcher.ts#send
- anchor notifications.store: symbol src/notifications/preferences/preference-store.ts#isMuted
- anchor notifications.rule: symbol src/notifications/preferences/channel-mute.ts#MuteRule
- anchor column: file db/migrations/20261201_add_muted_channels.sql
- anchor backfill: file scripts/backfill-muted-channels.ts

### Module map: Mutes live in notifications and are stored on the user row
```d2
direction: down
notifications: "notifications\n5 files + 2 tests · +76 −3\n3 new · 2 changed" {class: [service; changed]}
migrations: "db/migrations\n1 file · +1 −0" {class: [store; new]}
scripts: "scripts\n1 file · +11 −0" {class: [service; new]}
notifications -> migrations: stores mutes in users.muted_channels {class: new}
scripts -> migrations: backfills existing users {class: new}
```
- anchor notifications: module src/notifications/preferences/preference-store.ts
- anchor migrations: file db/migrations/20261201_add_muted_channels.sql
- anchor scripts: file scripts/backfill-muted-channels.ts
- files notifications: src/notifications/**, test/notifications/**

### How it flows: A muted email channel also drops the password-reset mail
```d2
shape: sequence-diagram
auth: PasswordResetService
dispatcher: Dispatcher
store: PreferenceStore
queue: deliver-email {class: queue}
auth -> dispatcher: send(password_reset, [email])
dispatcher -> store: isMuted(u1, "email")
store -> dispatcher: true
dispatcher -> dispatcher: skips email, whatever the category
dispatcher -> queue: nothing is queued {class: removed}
```
- anchor dispatcher: line src/notifications/dispatcher.ts:21
- anchor store: symbol src/notifications/preferences/preference-store.ts#isMuted

## Findings

### F1: Muting email also blocks password-reset mails
- anchor: line src/notifications/dispatcher.ts:21
- object: notifications.dispatcher
- real: yes, the mute check skips the channel for every category, Category.Security included
- unfixed: someone who muted email can no longer reset their password or see a new-login alert
- fix: ~3 lines
The new check skips the channel for every category, so a muted email also drops password resets and login alerts. Could security notifications bypass mutes?

### F2: The backfill loads every user before it updates one
- anchor: line scripts/backfill-muted-channels.ts:4
- object: backfill
- real: unsure, fine for thousands of users; the users table size is not in this PR
- unfixed: on a large table the script holds every id in memory and runs one UPDATE per user, for hours
- fix: ~5 lines
How many users does this run over? One `update users set muted_channels = '[]' where muted_channels is null` would do the same in a single statement.

### F3: isMuted reads the user row once per channel
- anchor: symbol src/notifications/preferences/preference-store.ts#isMuted
- object: notifications.store
- real: yes, send() calls isMuted per channel and each call runs its own query
- unfixed: up to three identical queries per notification; harmless now, noticeable in a big send
- fix: ~6 lines
Small one: `send` asks `isMuted` per channel, and each call reads the row again. Could `send` load the mutes once?

### F4: The mutes endpoint trusts the user id in the body
- anchor: line src/notifications/routes.ts:21
- object: notifications
- real: no, the handler uses req.user.id from requireUser; the body only carries the mutes
- unfixed: nothing
- fix: 0 lines
Can one user set another user's mutes through PUT /me/notifications/mutes?

## Published

### C1: module notifications
- thread: PRRT_kwDOH2x9Hc5nA1qK
- verdict: disputed
- reply: Notifications owns delivery, so the preferences stay with it. Happy to move them if you feel strongly.
- actual: still in src/notifications/preferences; accounts is unchanged
- anchor: module src/notifications/preferences/preference-store.ts
- object: notifications
> Mute preferences are user settings. Could they live in accounts, next to AccountSettings, so there is one place for them?

### C2: line src/notifications/dispatcher.ts:21
- thread: PRRT_kwDOH2x9Hc5nA1qL
- verdict: fixed as stated
- reply: Moved the check before queue.add in a4c21e0
- actual: send() skips a muted channel before it renders or queues anything, and a new test covers it
- anchor: line src/notifications/dispatcher.ts:21
- object: notifications.dispatcher
> The mute check runs after the delivery is queued, so a muted user still gets the message.

### C3: file db/migrations/20261201_add_muted_channels.sql
- thread: PRRT_kwDOH2x9Hc5nA1qM
- verdict: fixed differently
- reply: Added a backfill script instead of a default
- actual: the column still has no default; scripts/backfill-muted-channels.ts fills existing rows once, and PreferenceStore reads NULL as no mutes
- anchor: file db/migrations/20261201_add_muted_channels.sql
- object: column
> Existing users get NULL in muted_channels. Should the column default to '[]'?

### C4: symbol src/notifications/preferences/channel-mute.ts#MuteRule
- thread: PRRT_kwDOH2x9Hc5nA1qN
- verdict: not fixed
- reply: Renamed
- actual: the file is now channel-mute.ts, but the class is still MuteRule
- anchor: symbol src/notifications/preferences/channel-mute.ts#MuteRule
- object: notifications.rule
Written on GitHub directly, not from the tab.
> MuteRule reads like a moderation rule. ChannelMute?

### C5: symbol src/notifications/preferences/preference-store.ts#isMuted
- thread: PRRT_kwDOH2x9Hc5nA1qP
- verdict: not fixed
- actual: isMuted still takes a string; the author did not reply
- anchor: symbol src/notifications/preferences/preference-store.ts#isMuted
- object: notifications.store
> Could isMuted take a Channel instead of a string? Then a typo can't silently unmute anyone.
