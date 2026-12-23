<p align="center">
  <img src="docs/review-loop.gif" alt="A plan opens in Herdr as a diagram. The reviewer flicks through four views, answers a decision, comments on the Export worker box and sends the review. The agent revises the plan, and version 2 comes back with a Retry scheduler marked as new." width="100%">
</p>

<h1 align="center">architect</h1>

<p align="center"><b>See your agent's plan as diagrams before any code is written, and review the pull request the same way.</b></p>

<p align="center">
  <a href="docs/install.md">Install</a> ·
  <a href="#use-it">Use it</a> ·
  <a href="#what-a-plan-looks-like">Plan format</a> ·
  <a href="#inspect-a-pull-request">Inspect a PR</a> ·
  <a href="#the-command-line">Command line</a> ·
  <a href="#troubleshooting">Troubleshooting</a>
</p>

architect is a mod for the [Herdr](https://herdr.dev) desktop app. Your agent writes its plan as one Markdown file with [D2](https://d2lang.com) diagrams. Herdr shows it in a **Plan** tab, where you answer the open questions and comment on the boxes and arrows. One button sends your review back to the agent's terminal. The agent revises the plan, and the tab marks what changed.

When the code is there, the same diagrams review the pull request. Your agent draws what the PR does to the architecture and triages the problems its reviewer finds. You comment on modules, files and classes in an **Inspection** tab, keep or dismiss the agent's findings, and publish one GitHub review.

Agents usually plan in long text. You skim it, approve it, and find the misunderstanding in the pull request. A diagram shows you which parts are new, changed or removed while it still costs one comment to fix.

## Quick start

You need the Herdr desktop app, Node 20 or newer, and two diagram tools: [d2](https://d2lang.com/tour/install) and librsvg (the `rsvg-convert` command). Install them any way you like, for example with your system's package manager, Homebrew or mise. Both of these should print a version:

```sh
d2 --version
rsvg-convert --version
```

To inspect pull requests you also need the [GitHub CLI](https://cli.github.com), signed in:

```sh
brew install gh
gh auth login
```

Then ask an agent in Herdr:

```
Add the mod at https://github.com/jordyvanvorselen/herdr-architect, run its setup, and install its skill where you load your skills from
```

Or do it yourself:

```sh
git clone https://github.com/jordyvanvorselen/herdr-architect.git
cd herdr-architect
./scripts/install.sh
```

Either way you get the Plan and Inspection tabs, the `architect` command, and the `architect` and `inspect` skills. The setup installs the skills for Claude Code, OpenCode, Pi and Hermes; any other agent that supports skills puts them in its own folder when you use the prompt.

Start a new session of your agent in a Herdr terminal and ask for a plan:

```
/architect CSV export times out on large accounts. Fix it.
```

Or to review a pull request:

```
/inspect 412
```

That is for Claude Code and Hermes. In OpenCode start with `@architect` or `@inspect`, in Pi with `/skill:architect` or `/skill:inspect`.

The [install guide](docs/install.md) covers checking the install, updating, uninstalling and using other agents.

## Use it

![The Plan tab: views on the left, the diagram in the middle, decisions, comments and steps on the right](docs/review.png)

1. **Ask for a plan.** The agent reads your code, writes `.architect/plan.md`, checks it and opens the Plan tab. Then it stops and waits for you.
2. **Look at the views.** Each view answers one question, and its title says the answer. Green is new, yellow is changed, red is removed, and everything else stays as it is.
3. **Answer the decisions** in the right column. The agent marks the option it recommends. Leave one open if you don't know yet.
4. **Comment on what's wrong.** Click a box, an arrow or a decision and type. Steps have their own comment button. Click a step to outline the parts it touches.
5. **Send the review.** The agent gets your answers and comments in its terminal and revises the same plan.
6. **Check the new version.** A banner counts the changes since your review, and new or changed parts get a dashed outline.
7. **Approve.** The agent builds the steps in order, one pull request at a time.

![Version 2 of the plan: a banner says "Since v1: 2 new" and the new Retry scheduler is outlined](docs/revision.png)

Your draft answers and comments are saved, so they survive a restart of Herdr.

### Keys and gestures

| Do | With |
|---|---|
| Next or previous view | `↓` `↑`, `j` `k` or `]` `[` |
| Zoom in, out, back to fit | `=` `-` `0`, `⌘`/`Ctrl` scroll or pinch |
| Move around a zoomed diagram | drag or scroll |
| Save or cancel a comment | `⌘↵`/`Ctrl+↵` or `Esc` |
| Clear the selected step | `Esc` |

You can also open the tab from Herdr's command palette with **Architect: open plan**. It looks for plans in the folders of the current space.

## What a plan looks like

A plan is a plain file, `.architect/plan.md`. This is part of the one in the pictures:

````markdown
# CSV export of orders

> Goal: Account owners export any number of orders without the request timing out.

## Decisions
### D1: Where should the export run?
- (recommended) In a background job that writes the file to storage
- Inside the API request, streaming rows as they are read

## Views
### What changes: Exports run in a worker, outside the API request
The API only accepts the request. A new worker builds the file.
```d2
backend: orders-api {
  api: Export endpoint {class: [service; changed]}
  jobs: Export queue {class: [queue; new]}
  worker: Export worker {class: [service; new]}
  api -> jobs: queues export {class: new}
  jobs -> worker: delivers job {class: new}
}
```

## Steps
1. Add the export table
   - touches: export
   - pr: A
````

The agent describes structure only. Colours come from your Herdr theme, so every plan uses the same visual language:

- **Shape is the kind of thing:** `service`, `store`, `queue`, `person` or `external`.
- **Colour is what happens to it:** `new`, `changed` or `removed`.

The usual views are *What changes*, *How it flows*, *What data*, *What states* and *What order*. The agent picks the ones the plan needs and can invent another. There are three full plans in [`mods/architect/examples`](mods/architect/examples).

### Plans are checked before you see them

`architect check` compiles every diagram and looks for what makes plans hard to review: too many boxes in one view, arrows without a label, titles that don't make a claim, steps that depend on a missing step. Each message says what to fix. The Plan tab shows the result in its footer. It never stops you from sending or approving.

### Tell it how you like your plans

Write your preferences in `~/.config/herdr-app/data/architect/AGENTS.local.md`, such as "always include a rollout view" or "keep it to three views". The agent reads that file before it writes a plan.

## Inspect a pull request

![The Inspection tab: views on the left, the module map in the middle with RedisCounter outlined, and the finding about it on the right, kept and ready to publish](docs/inspection.png)

An inspection serves two passes in one place. Yours is about structure: what goes in which module, how files and packages are named, how events are used. The agent's is about bugs, found by a reviewer skill you choose.

1. **Ask for an inspection.** In the PR's repository, run `/inspect 412`. The agent stores the PR's diff, reads the code, draws the views and runs the reviewer. Then it writes `.architect/inspect-412.md`, checks it, opens the Inspection tab and stops.
2. **Look at the views.** A module map comes first. The agent adds what the PR needs, such as *Events*, *How it flows*, or *Plan vs actual* when the PR was built from an approved plan. Boxes with findings carry a count.
3. **Triage the findings** in the right column. Each one says whether the agent thinks it is real, what happens if it stays, and roughly how many lines the fix takes. **Keep** it, **Edit** its text, or **Dismiss** it. Nothing is published unless you keep it. Findings the agent thinks are not real start dismissed, in one group you can open.
4. **Comment on what's wrong.** Click a module, a class or a view and type. The popup says where the comment lands on GitHub and shows a few lines of that place. You can pick another file of the module. Your comments are posted exactly as you wrote them.
5. **Publish.** The button counts the comments. Its menu holds the verdict: Comment, Approve or Request changes. A confirm lists every comment with its full text and where it lands; press `⌘↵` or Publish and architect posts exactly that as one GitHub review with your own `gh` login. If anything changed while the confirm was open, nothing is posted and the confirm opens again with the new state. If any comment fails, nothing is left on the PR.

Every comment lands in the diff, so each one gets a thread the author can answer and you can resolve. A comment that can't go on its line goes on its file instead, and the popup and the confirm say so ("Lands on the file: …"). It is never dropped, and your own text is never changed.

### Round 2

After the author pushed, run `/inspect 412` again. The agent reads what you published, the author's replies and the new commits. It adds a *Review vs actual* view with a verdict per comment: fixed as stated, fixed differently, not fixed, or disputed. New code gets findings as in round 1. Threads you started on GitHub yourself are listed too.

Each card puts what you asked, what the author replied and what the code shows side by side. **Follow up** replies in the same thread. **Accept** or **Let it go** resolves it. Threads fixed as stated are ticked to resolve, and you can untick them in the confirm. Architect only resolves threads you started, and only where GitHub lets you.

### Keys

The keys of the Plan tab work here too. In the right column:

| Do | With |
|---|---|
| Next or previous finding | `n` `p` |
| Keep, dismiss, edit | `y` `x` `e` |
| Comment on the selected box or the view | `c` |
| Round 2: follow up, accept or let go, resolve | `f` `a` `r` |
| Clear the selection | `Esc` |

You can also open the tab from Herdr's command palette with **Architect: open inspection**.

### What an inspection looks like

An inspection is a plain file next to the plan. This is part of [`examples/inspect-rate-limiter`](mods/architect/examples/inspect-rate-limiter/inspect-214.md):

````markdown
# PR #214: Count requests per API key in the gateway (log-only)

> Base: main · Head: feature/rate-limiter-log-only · commit 89b87ae7ee0c6bdba4dcff911b4c445a392b604a · 7 files · round 1
> No reviewer skill is named in your preferences, so these findings come from my own review.

## Views

### Module map: A new RateLimiter counts every request before the router
```d2
gateway: gateway {
  main: main.go {class: [service; changed]}
  limiter: RateLimiter {class: [service; new]}
  counter: RedisCounter {class: [service; new]}
  router: Router {class: service}
  main -> limiter: wraps the router in {class: new}
  limiter -> counter: counts with {class: new}
  limiter -> router: passes on {class: new}
}
```
- anchor gateway.main: file gateway/main.go
- anchor gateway.limiter: symbol gateway/limiter/limiter.go#RateLimiter

## Findings

### F1: A counter can outlive its window for good
- anchor: line gateway/limiter/redis_counter.go:28
- object: gateway.counter
- real: yes, EXPIRE is a second call whose error is dropped; a restart or a Redis hiccup between INCR and EXPIRE leaves a key with no TTL
- unfixed: keys without a TTL pile up in Redis, one per key, path and minute, until memory runs out
- fix: ~6 lines
If the pod stops or Redis blips between `INCR` and `EXPIRE`, this bucket never expires, and its error is ignored. Could both go in one pipeline (`TxPipelined`), or use `SET NX EX` before `INCR`?
````

Views use the same shapes and colours as plans. An `anchor` line says what a box is in the code: a `module`, a `file`, a `symbol` or a `line`. That decides where a comment on the box lands. The PR's diff is stored next to the inspection as `inspect-214.diff`, so `architect check` can test every anchor against it without going online.

There are three full inspections in [`mods/architect/examples`](mods/architect/examples): a small PR checked against its plan, a 40-file PR with a detail view per module, and a round 2.

### Name your reviewer

Write per-project preferences in `.architect/AGENTS.local.md` in your worktree. The agent reads it after the global file, and it wins where the two differ. For example:

```markdown
Use the review-pr skill to find problems.
Modules are the Spring Modulith modules.
Set aside everything under generated/.
```

With no reviewer named, the agent reviews the PR itself and says so in the inspection's opening line. Architect never writes either preferences file.

## The command line

The agent uses these commands, and you can too. Each one works on `./.architect/plan.md` unless you pass another path, or `--inspect <pr>` for `./.architect/inspect-<pr>.md`.

| Command | Does |
|---|---|
| `architect init` | Writes a starter plan. `--force` overwrites an existing one. |
| `architect init --inspect <pr>` | Writes a starter inspection of that pull request. |
| `architect check` | Checks the plan or inspection and its diagrams. An inspection is also checked against its stored diff. `--json` for machine-readable output. |
| `architect render --out <dir>` | Writes every view as SVG and PNG. `--light` for a light theme, `--scale N` for the PNG size. |
| `architect open` | Opens the Plan tab, or the Inspection tab for an inspection. Reviews of a plan go to the terminal you run it from. `--dry-run` only prints the command. |
| `architect guide` | Prints the path of the guide that agents follow. |
| `architect setup` | Links this command and installs the `architect` and `inspect` skills for your agents. `install.sh` runs it for you. |

Exit codes: `0` is fine, `1` means the plan or inspection has errors or the command failed, `2` means the command was used wrongly.

## Where your files are

| Path | What it is |
|---|---|
| `.architect/plan.md` | The plan, in your project. |
| `.architect/review.md` | The last review you sent. |
| `.architect/inspect-<pr>.md` | An inspection. There can be several next to the plan. |
| `.architect/inspect-<pr>.diff` | The PR's diff, stored by the agent with `gh pr diff`. |
| `.architect/inspect-<pr>.published.md` | Every comment you published on that PR, its place and its thread, over all rounds. Round 2 reads it. |
| `.architect/AGENTS.local.md` | Your preferences for this project. You write it. |
| `~/.config/herdr-app/data/architect/` | Drafts, rendered diagrams, every version you reviewed or published, and your global preferences. |
| `~/.config/herdr-app/mods/architect/` | The mod. Don't edit it here: the next install replaces it. |

If you don't want plans and inspections in git, add `.architect/` to your `.gitignore`.

architect has no npm dependencies. Diagrams are drawn on your machine. A plan review goes to your agent's terminal, and from there it is handled like anything else you type to that agent.

The mod itself goes online for two things. At most once a day, an open tab asks GitHub for the latest architect release, without your login; set Herdr's own updates to off to stop that. Everything else goes through `gh` with your login. When you press **Publish** in the Inspection tab, it reads the PR and posts the review you confirmed. When round 2 opens, it reads your threads once, to show which ones you can resolve. Nothing else in the tab or the `architect` command uses the network. To write an inspection, the agent runs `gh` itself to read the PR, its diff and its threads. It never posts: publishing is yours.

## Good to know

- It works wherever Herdr, d2 and a POSIX shell do. It is tested on macOS and Linux; Windows is not supported.
- Plans and inspections on another machine work too, when you open that machine's spaces in your Herdr. Your own computer needs the mod and d2, because it draws the diagrams. A saved change shows up within a few seconds. An inspection is published by `gh` on that machine, with the login it has there.
- There is one plan per worktree, and one inspection per pull request.
- Inspections work with GitHub only.
- You can comment on boxes, arrows, views, steps and decisions, but not on a selected piece of text.
- If you open the same plan in two Plan tabs, the last one to save its draft wins.

## Troubleshooting

| You see | Do this |
|---|---|
| `architect: command not found` | Add `~/.local/bin` to your `PATH`. |
| "One step left" | The mod is there but the command isn't. Run the line the tab shows. |
| "d2 was not found" | [Install d2](https://d2lang.com/tour/install), check that `d2 --version` works in a new terminal, and reopen the tab. |
| "Can't read the plan on …" or "Can't read the inspection on …" | Herdr can't reach that machine. Check it under Settings > Machines; the tab keeps trying. |
| "Waiting for the plan" for a plan on another machine | If the card doesn't name that machine, the mod on your own computer is older than the plan's. Update it there. |
| Blurry diagrams when zoomed in | Install librsvg, check that `rsvg-convert --version` works, and reopen the tab. |
| "No agent linked" or "The agent that opened this plan is gone" | Send anyway. Herdr asks which agent should get the review. |
| "No agent is running in that terminal" | The plan was opened from a plain shell, or the agent has stopped. Choose **Pick an agent**. A shell could run the review as commands. |
| "GitHub CLI not found" | Run `brew install gh` and `gh auth login`, then press **Publish** again. |
| "Sign in to GitHub" | Run `gh auth login` in a terminal, then press **Publish** again. Nothing was posted. |
| "The PR has new commits since this inspection" in the confirm | Your comments go on the version you inspected. To review the new commits too, run `/inspect <pr>` again first. |
| "The PR changed since this inspection" | The inspection doesn't pin the full commit it was written for. Run `/inspect <pr>` again. |
| "Lost the connection to …" | Press **Publish** again when that machine is back. architect first checks what reached GitHub, so nothing is posted twice. |
| "You have an unsubmitted review on GitHub" | Submit or discard your pending review on github.com. architect leaves it alone. |
| "This view does not compile" | The tab shows d2's message and the line. Ask the agent to run `architect check` and fix it. |

More in the [install guide](docs/install.md#if-something-goes-wrong).

## Development

```sh
npm test             # needs d2
./scripts/sync.sh    # copy the mod to Herdr, which reloads it
```

`mods/architect/core` holds the logic shared by the tabs and the command line, including the GitHub calls as data, `ui` the Plan and Inspection tabs, and `bin` the CLI. [`docs/internal`](docs/internal) has the spec, the decisions behind it and the checks that need a person. Want to change something? Start with [CONTRIBUTING.md](CONTRIBUTING.md).

## Changes

See the [changelog](mods/architect/CHANGELOG.md).

## License

[MIT](LICENSE)
