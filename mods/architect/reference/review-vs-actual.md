# Review vs actual

The question: **was each comment published in the last round fixed the way
the author says?**

Round 2 and later only. The author pushed and replied; this view checks the
replies against the code, so the person doesn't have to.

## Use it when

- `/inspect <pr>` runs again after a review was published from the tab
  (`.architect/inspect-<pr>.published.md` exists) or the person reviewed the
  PR on GitHub before.

## Don't use it for

- New code since the last round. That gets findings and the usual views, like
  round 1; the tab outlines what changed since the last round on its own.
- Threads other people started. Read them as context; never list or judge them.

## What to read

1. `.architect/inspect-<pr>.published.md`: every comment the tab posted, in
   every round so far, where it landed and its thread id. It accumulates: each
   entry names its round, and `R…` entries are the person's follow-up replies
   in an existing thread (judge the comment, not the reply). Never edit it.
   Copy each `C…` entry over as it is (heading, fields and quote), then add
   `verdict`, `reply` and `actual` to its field lines, above the quote. The
   record's own fields (`round`, `author`, `placement`, `url`…) may stay:
   `architect check` reads them as fields, never as note text.
2. The threads with the author's replies, read-only:

   ```sh
   gh api graphql -F owner='{owner}' -F repo='{repo}' -F number=<pr> -f query='
   query($owner:String!,$repo:String!,$number:Int!){repository(owner:$owner,name:$repo){pullRequest(number:$number){
     author{login} headRefOid
     reviewThreads(first:100){nodes{id isResolved isOutdated path line
       comments(first:50){nodes{author{login} body createdAt viewerDidAuthor url}}}}}}}'
   ```

   A thread whose first comment has `viewerDidAuthor: true` was started by the
   person. Match it to `published.md` by thread id. A thread the person
   started that `published.md` doesn't have was written on GitHub directly:
   list it too, with the note "Written on GitHub directly, not from the tab."
3. The commits since the last round (`gh pr view <pr> --json commits`) and the
   code as it is now. Store the diff again first
   (`gh pr diff <pr> > .architect/inspect-<pr>.diff`) and put the new
   `headRefOid` in the header as `commit <sha>`.

## The Published section

One entry per comment, after Findings:

```markdown
## Published

### C1: module notifications
- thread: PRRT_kwDOH2x9Hc5nA1qK
- verdict: disputed
- reply: Notifications owns delivery, so the preferences stay with it.
- actual: still in src/notifications/preferences; accounts is unchanged
- anchor: module src/notifications/preferences/preference-store.ts
- object: notifications
> Mute preferences are user settings. Could they live in accounts?
```

- The heading names the comment's place (`module …`, `file …`, `line …`).
- `thread`: the GitHub thread id. Without it the tab can't reply or resolve.
- `reply`: the author's answer, shortened to one line; leave the field out when
  there is none.
- `actual`: what the code shows now, as evidence a person can check: a file, a
  line, a commit. Never just "fixed".
- `object`: the box in the view the comment is about, so the card and the box
  point at each other.
- The `>` lines quote the comment **exactly as it was posted**. Never shorten
  or reword it.

| Verdict | Symbol | Means |
|---|---|---|
| `fixed as stated` | ✓ | the code does what the reply says, and it answers the comment |
| `fixed differently` | ~ | it is addressed, another way than asked; `actual` says how |
| `not fixed` | ✗ | the code doesn't answer the comment, whatever the reply says |
| `disputed` | ? | the author disagrees and changed nothing |

A comment without a reply and without a change is `not fixed`. A reply that
says "done" while the code says otherwise is `not fixed`, with the evidence.

## The diagram

The objects the published comments are about, in the shapes of round 1, with a
verdict line for each: `- verdict <d2 id>: <verdict>[, <note>]`. Reuse the ids
of round 1 so "since round 1" outlines work. Give each commented thing its own
box; when two comments share one, the box carries the verdict of the comment
still open, and each card keeps its own.

Title: the count, as a claim. "3 of 5 comments are settled", "Two of five
comments are settled; the rename and the Channel type are not". This is `V1`
in round 2: it is what the person came back for. The other views move down;
the tab pairs them with round 1's by kind and title, not by position.

## Template

```d2
direction: down
<module>: <module> {
  <x>: <ClassName> {class: [service; changed]}
  <y>: <ClassName> {class: [store; new]}
  <x> -> <y>: <verb phrase>
}
```
- verdict <module>: disputed, <why, in a few words>
- verdict <module>.<x>: fixed as stated
- verdict <module>.<y>: not fixed, <what the code shows>

## A good example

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
notifications.store -> column: reads and writes {class: new}
```
- verdict notifications: disputed, the author keeps preferences next to delivery
- verdict notifications.dispatcher: fixed as stated
- verdict column: fixed differently, a backfill script instead of a column default
- verdict notifications.rule: not fixed, only the file was renamed
- verdict notifications.store: not fixed, isMuted still takes a string

Why it works: five verdicts on five boxes, readable at a glance. `accounts`
stays in the picture because the disputed comment is about it. Every verdict's
note is evidence, not a mood.

## A bad example

```d2
direction: down
c1: Comment 1 {class: service}
c2: Comment 2 {class: service}
c3: Comment 3 {class: service}
```
- verdict c1: fixed as stated
- verdict c2: fixed as stated
- verdict c3: fixed as stated

What is wrong: boxes for comments instead of the code they are about, so the
picture says nothing the card list doesn't. Three times "fixed as stated" on the
author's word, with no evidence the person could check.

## Mistakes agents make

- Trusting the reply. Read the code at the current head; "done" is a claim.
- Rewording the person's comment in the quote. It is what GitHub shows; the tab
  matches on it.
- Resolving or replying yourself. The tab does that when the person presses
  Publish, and only for threads the person started.
- Judging threads other reviewers started. They are not the person's to settle.
- Dropping a comment that is settled. List every published comment with its
  verdict; settled ones collapse in the tab on their own.
