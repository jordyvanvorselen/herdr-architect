<p align="center">
  <img src="docs/review-loop.gif" alt="A plan opens in Herdr as a diagram. The reviewer flicks through four views, answers a decision, comments on the Export worker box and sends the review. The agent revises the plan, and version 2 comes back with a Retry scheduler marked as new." width="100%">
</p>

<h1 align="center">architect</h1>

<p align="center"><b>See your agent's plan as diagrams, and review it before any code is written.</b></p>

<p align="center">
  <a href="docs/install.md">Install</a> ·
  <a href="#use-it">Use it</a> ·
  <a href="#what-a-plan-looks-like">Plan format</a> ·
  <a href="#the-command-line">Command line</a> ·
  <a href="#troubleshooting">Troubleshooting</a>
</p>

architect is a mod for the [Herdr](https://herdr.dev) desktop app. Your agent writes its plan as one Markdown file with [D2](https://d2lang.com) diagrams. Herdr shows it in a **Plan** tab, where you answer the open questions and comment on the boxes and arrows. One button sends your review back to the agent's terminal. The agent revises the plan, and the tab marks what changed.

Agents usually plan in long text. You skim it, approve it, and find the misunderstanding in the pull request. A diagram shows you which parts are new, changed or removed while it still costs one comment to fix.

## Quick start

You need the Herdr desktop app, Node 20 or newer, and two diagram tools: [d2](https://d2lang.com/tour/install) and librsvg (the `rsvg-convert` command). Install them any way you like, for example with your system's package manager, Homebrew or mise. Both of these should print a version:

```sh
d2 --version
rsvg-convert --version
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

Either way you get the Plan tab, the `architect` command and the `architect` skill. The setup installs the skill for Claude Code, OpenCode, Pi and Hermes; any other agent that supports skills puts it in its own folder when you use the prompt.

Start a new session of your agent in a Herdr terminal and ask for a plan:

```
/architect CSV export times out on large accounts. Fix it.
```

That is for Claude Code and Hermes. In OpenCode start with `@architect`, in Pi with `/skill:architect`.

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

## The command line

The agent uses these commands, and you can too. Each one works on `./.architect/plan.md` unless you pass another path.

| Command | Does |
|---|---|
| `architect init` | Writes a starter plan. `--force` overwrites an existing one. |
| `architect check` | Checks the plan and its diagrams. `--json` for machine-readable output. |
| `architect render --out <dir>` | Writes every view as SVG and PNG. `--light` for a light theme, `--scale N` for the PNG size. |
| `architect open` | Opens the Plan tab. Reviews go to the terminal you run it from. `--dry-run` only prints the command. |
| `architect guide` | Prints the path of the guide that agents follow. |
| `architect setup` | Links this command and installs the skill for your agents. `install.sh` runs it for you. |

Exit codes: `0` is fine, `1` means the plan has errors or the command failed, `2` means the command was used wrongly.

## Where your files are

| Path | What it is |
|---|---|
| `.architect/plan.md` | The plan, in your project. |
| `.architect/review.md` | The last review you sent. |
| `~/.config/herdr-app/data/architect/` | Drafts, rendered diagrams, every version you reviewed, and your preferences. |
| `~/.config/herdr-app/mods/architect/` | The mod. Don't edit it here: the next install replaces it. |

If you don't want plans in git, add `.architect/` to your `.gitignore`.

architect has no npm dependencies. Diagrams are drawn on your machine. Your review goes to your agent's terminal, and from there it is handled like anything else you type to that agent.

The only thing architect asks the network is whether there is a newer version: at most once a day, an open Plan tab asks GitHub for the latest architect release, without your login. Set Herdr's own updates to off to stop that.

## Good to know

- It works wherever Herdr, d2 and a POSIX shell do. It is tested on macOS and Linux; Windows is not supported.
- Plans on another machine work too, when you open that machine's spaces in your Herdr. Your own computer needs the mod and d2, because it draws the diagrams. A saved change shows up within a few seconds.
- There is one plan per worktree.
- You can comment on boxes, arrows, views, steps and decisions, but not on a selected piece of text.
- If you open the same plan in two Plan tabs, the last one to save its draft wins.

## Troubleshooting

| You see | Do this |
|---|---|
| `architect: command not found` | Add `~/.local/bin` to your `PATH`. |
| "One step left" | The mod is there but the command isn't. Run the line the tab shows. |
| "d2 was not found" | [Install d2](https://d2lang.com/tour/install), check that `d2 --version` works in a new terminal, and reopen the tab. |
| "Can't read the plan on …" | Herdr can't reach that machine. Check it under Settings > Machines; the tab keeps trying. |
| "Waiting for the plan" for a plan on another machine | If the card doesn't name that machine, the mod on your own computer is older than the plan's. Update it there. |
| Blurry diagrams when zoomed in | Install librsvg, check that `rsvg-convert --version` works, and reopen the tab. |
| "No agent linked" or "The agent that opened this plan is gone" | Send anyway. Herdr asks which agent should get the review. |
| "No agent is running in that terminal" | The plan was opened from a plain shell, or the agent has stopped. Choose **Pick an agent**. A shell could run the review as commands. |
| "This view does not compile" | The tab shows d2's message and the line. Ask the agent to run `architect check` and fix it. |

More in the [install guide](docs/install.md#if-something-goes-wrong).

## Development

```sh
npm test             # needs d2
./scripts/sync.sh    # copy the mod to Herdr, which reloads it
```

`mods/architect/core` holds the logic shared by the tab and the command line, `ui` the Plan tab, and `bin` the CLI. [`docs/internal`](docs/internal) has the spec, the decisions behind it and the checks that need a person. Want to change something? Start with [CONTRIBUTING.md](CONTRIBUTING.md).

## Changes

See the [changelog](mods/architect/CHANGELOG.md).

## License

[MIT](LICENSE)
