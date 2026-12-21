# Module map

The question: **which modules does this pull request touch, how much, and how
do they depend on each other afterwards?**

Every inspection starts with this view, as `V1`. It is the person's first
look at the PR and the view their structural comments hang on: naming, what
belongs in which module, which way the dependencies point.

## Use it when

- Always. It is the one view no inspection leaves out.

## Don't use it for

- The order of calls on one path: that is a flow view (`how-it-flows.md`).
- Who sends and who listens to an event: that is an events view (`events.md`).
- Lines of code. The tab is not a code viewer; a box stands for a module, a
  file or a class, never for a hunk.

## What counts as a module

The project's own unit, as the code and the person name it: a package, a
Django app, a Gradle or Maven module, a Spring Modulith module, a top-level
folder of a monorepo. When the preferences say what a module is ("modules are
the Spring Modulith modules"), use exactly that. Never invent a grouping the
code doesn't have: the person comments on the structure as it is.

## One level or two

- **Up to about 9 boxes**: one view. Each module is a container with the
  changed classes or files inside it.
- **More than that**: two levels. An overview with **one box per module**,
  then a detail view `Module map › <module>: <claim>` for each module that
  needs one. Only modules with something to look at get a detail view; a
  module with one changed config file doesn't.

The tab nests the detail views under the overview in its rail, by the
`Module map › <module>` kind. Use the module's name as it is in the overview.

## Counts on a module box

A module box shows counts, not files. Write them as label text, one fact per
line:

```d2
alarm: "alarm\n14 files + 8 tests · +980 −40\n9 new · 5 changed" {class: [service; changed]}
```

- **Tests are a second count** ("14 files + 8 tests"), so they stay with what
  they test instead of becoming a module of their own.
- `+980 −40` is added and removed lines, tests included, as `git diff --numstat`
  counts them.
- The status counts (`9 new · 5 changed · 2 removed · 6 moved in`) count the
  files that are not tests.
- Give the box its own status class: `new` for a module the PR creates,
  `changed` when it changes, `removed` when it goes away.

## Moves

A file that moves between modules is a structural fact the person wants to
see. Draw it as **its own labelled arrow** from the old module to the new one,
with the `changed` class: `checkout -> payments: moved 6 files {class: changed}`.
There is no `moved` class.

In a detail view, files that moved without changing collapse into one text
line inside their container:
`moved: "+ moved unchanged: gateway.py, money.py" {shape: text}`.

## Set aside

Generated code, migrations, lock files, snapshots and pure renames go into one
dashed box with a count and what is in it:

```d2
aside: "Set aside\n15 files\ngenerated client, migrations" {style.stroke-dash: 4}
```
- aside aside: clients/stripe/**, **/migrations/**

Its files are still listed in the tab's right column, so nothing is hidden.
Set aside what the person doesn't need to read, never what you didn't read:
a finding can still anchor in a set-aside file (a migration that runs in the
wrong order is a real problem).

## Anchors and files

Under the d2 block, give every box its anchor and its files:

- `- anchor <id>: module <path>` says where a comment on the module lands. Pick
  the **most logical place**: the file that defines the module (`apps.py`,
  `package-info.java`, `index.ts`, `build.gradle`) when the PR changes it,
  else its central changed class, the file a reader would open first. It must
  be a changed file of the PR (a module anchor may also name a folder; it then
  lands on the folder's first changed file).
- `- files <id>: <paths or globs>` lists the module's files (tests included).
  The tab shows them per module, offers them as other landing places in the
  comment popup, and `architect check` warns about every changed file no box
  claims.
- In a detail view anchor each class at its declaration:
  `- anchor payments.service: symbol payments/services.py#PaymentService`.

## Template (overview)

```d2
direction: down
<a>: "<module>\n<n> files + <n> tests · +<added> −<removed>\n<n> new · <n> changed" {class: [service; changed]}
<b>: "<module>\n<n> files + <n> tests · +<added> −<removed>\n<n> new" {class: [service; new]}
aside: "Set aside\n<n> files\n<what>" {style.stroke-dash: 4}
<a> -> <b>: moved <n> files {class: changed}
<a> -> <b>: <verb phrase: what a uses b for> {class: new}
```

## Template (detail)

```d2
direction: down
<a>: <module> {
  <x>: <ClassName> {class: [service; new]}
  <y>: <ClassName> {class: [store; changed]}
  moved: "+ moved unchanged: <file>, <file>" {shape: text}
  <x> -> <y>: <verb phrase> {class: new}
}
```

Title: what the PR does to the structure, as a claim. "Payments leave checkout
and report back through signals", "A new RateLimiter counts every request
before the router".

## A good example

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

Why it works: 40 changed files in six boxes. The person sees the move, the new
dependency direction (payments no longer reached through checkout's internals,
orders reached by signal) and the size of each module before reading a line.
The set-aside box says what was left out and how much.

## A bad example

```d2
direction: right
a: payments/services.py {class: [service; changed]}
b: payments/webhooks.py {class: [service; new]}
c: payments/events.py {class: [service; new]}
d: checkout/services.py {class: [service; changed]}
e: checkout/views.py {class: [service; changed]}
f: orders/receivers.py {class: [service; new]}
g: notifications/receivers.py {class: [service; changed]}
h: tests {class: [service; changed]}
i: migrations {class: [store; new]}
j: clients/stripe {class: [service; changed]}
e -> a: calls
b -> c: uses
c -> f: uses
c -> g: uses
```

What is wrong: files instead of modules, so the view is over budget and still
doesn't show the structure. The move from checkout to payments is invisible.
Tests are a box of their own, far from what they test. Generated code sits next
to hand-written code as if it needed the same attention. The labels ("uses")
say nothing.

## Mistakes agents make

- Drawing the whole system. Show the modules the PR touches plus the one
  unchanged neighbour that makes a dependency understandable.
- Counting by eye. Take the numbers from the stored diff (`git diff --numstat`
  or the diff's own headers) and check that the boxes add up to the header's
  file count, set-aside box included.
- Hiding a surprising change in the set-aside box. A hand-edited "generated"
  file or a migration that drops a column is not noise.
- Giving a module's anchor to a test file or a file that only moved. Land
  module comments where the module is defined or where its main change is.
- Detail views for every module. Two or three detail views is usual for a
  large PR; the overview is enough for the rest.
