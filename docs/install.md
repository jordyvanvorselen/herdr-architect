# Install architect

This takes a few minutes. You end up with three things:

- the **Plan and Inspection tabs**, a mod in the Herdr desktop app
- the **`architect` command**, which your agent uses to check and open plans and inspections
- the **`architect` and `inspect` skills** for Claude Code, OpenCode, Pi and Hermes, whichever you have

## Before you start

| You need | Check it with | Get it |
|---|---|---|
| Herdr desktop app | `herdr-app --version` | [herdr.dev](https://herdr.dev) |
| Node 20 or newer | `node --version` | [nodejs.org](https://nodejs.org) or your package manager |
| d2 0.11 | `d2 --version` | [d2lang.com](https://d2lang.com/tour/install) or your package manager |
| librsvg (recommended) | `rsvg-convert --version` | your package manager (`librsvg`, or `librsvg2-bin` on Debian and Ubuntu) |
| GitHub CLI, signed in (for inspections) | `gh auth status` | [cli.github.com](https://cli.github.com), then `gh auth login` |

It does not matter how the tools were installed. architect looks on the `PATH`, then (in the Plan tab) on the `PATH` of your login shell, which covers version managers such as mise, then in the usual install folders.

Labels use Arial on macOS. Elsewhere fontconfig (`fc-match`) picks an installed sans-serif TrueType font, such as Liberation Sans, DejaVu Sans or Noto Sans. Without one, labels may not fit their boxes.

d2 draws the diagrams. librsvg keeps them sharp when you zoom in, and lets your agent look at its own diagrams as PNG files. The GitHub CLI is only needed to inspect pull requests: the agent reads the PR with it, and the Inspection tab publishes your review with it.

architect was tested with Herdr 0.1.21 and d2 0.11.0.

## 1. Install

### Let an agent do it

Ask an agent in a Herdr terminal:

```
Add the mod at https://github.com/jordyvanvorselen/herdr-architect, run its setup, and install its skill where you load your skills from
```

It reads [RECIPE.md](../RECIPE.md) and the files, copies the mod to `~/.config/herdr-app/mods/architect` and checks it. The setup links the `architect` command and adds the skills for the agents it knows. The agent then makes sure the skills are in its own skills folder, wherever that is. If it skipped the setup, run it yourself:

```sh
node ~/.config/herdr-app/mods/architect/bin/architect.mjs setup
```

### Do it yourself

```sh
git clone https://github.com/jordyvanvorselen/herdr-architect.git
cd herdr-architect
./scripts/install.sh
```

The script:

1. stops with a message if Node, Herdr or `rsync` is missing
2. copies the mod to `~/.config/herdr-app/mods/architect`, replacing an older copy
3. asks Herdr to check that the mod loads
4. links the command to `~/.local/bin/architect`
5. copies the skills to each agent you have (see the table below)
6. tells you if d2 or librsvg is missing, or if `~/.local/bin` is not on your `PATH`

If you already have a different skill called `architect` or `inspect`, or another command called `architect`, the script leaves it alone and says so.

Keep the cloned folder: you need it to update. If you moved Herdr's home with `HERDR_APP_HOME`, the script uses that folder.

| Agent | The skills go to | Moved with | Use it with |
|---|---|---|---|
| Claude Code | `~/.claude/skills/architect` and `/inspect` | `CLAUDE_CONFIG_DIR` | `/architect`, `/inspect` |
| OpenCode | `~/.config/opencode/skills/architect` and `/inspect` | `OPENCODE_CONFIG_DIR`, `XDG_CONFIG_HOME` | `@architect`, `@inspect` |
| Pi | `~/.pi/agent/skills/architect` and `/inspect` | `PI_CODING_AGENT_DIR` | `/skill:architect`, `/skill:inspect` |
| Hermes | `~/.hermes/skills/architect` and `/inspect` | `HERMES_HOME` | `/architect`, `/inspect` |

An agent counts as present when its config folder exists. If you add one later, run `architect setup` again. Each Hermes profile has its own skills: run `architect setup` from inside the profile. Setup replaces an older copy of these skills, including changes you made to them; put your own rules in `~/.config/herdr-app/data/architect/AGENTS.local.md` instead.

Start a new agent session afterwards, so it finds the skills.

### Another agent

Any agent that runs in a Herdr terminal and can use the shell can write plans and inspections. Tell it:

> Run `architect guide`, read the file it prints, and write me a plan for …

or:

> Run `architect guide`, read the file it prints, and inspect pull request 412

To make that permanent, put it in the instructions file your agent reads, such as `AGENTS.md`.

## 2. Check that it works

In a Herdr terminal, open one of the example plans:

```sh
mkdir -p /tmp/architect-demo/.architect
cd /tmp/architect-demo
cp "$(dirname "$(architect guide)")/examples/async-export/plan.md" .architect/plan.md
architect check
architect open
```

`architect check` prints `No problems.` and a Plan tab opens with four views.

This plan is only for looking around. A review goes to the terminal that ran `architect open`, and here that is your own shell, which could run the text as commands. If you click **Send review** or **Approve plan**, architect warns you first. Choose **Cancel**.

To look at an inspection too, copy one of the example inspections with its diff:

```sh
cp "$(dirname "$(architect guide)")"/examples/inspect-rate-limiter/inspect-214.* .architect/
architect check --inspect 214
architect open --inspect 214
```

`architect check` prints `No problems.` and an Inspection tab named "PR #214" opens with three views and the agent's findings. This folder has no GitHub pull request behind it, so **Publish** can only explain why it can't post.

## 3. Make your first plan

Go to a project in a Herdr terminal, start your agent and ask (`@architect` in OpenCode, `/skill:architect` in Pi):

```
/architect <what you want to build or fix>
```

The Plan tab opens when the plan is ready. [How to review it](../README.md#use-it) is in the README.

To review a pull request, start Claude Code in a worktree of its repository and ask:

```
/inspect <pr number>
```

The Inspection tab opens when the inspection is ready. [How to inspect](../README.md#inspect-a-pull-request) is in the README.

## Update

When a new version is out, the Plan and Inspection tabs show a yellow label such as "0.4.0 available". Click it: an agent installs that release in a new tab, and the release notes open when it is done.

To update by hand: if an agent added the mod, ask it to update the mod from the same address and run the setup again. If you cloned the repository, run this in that folder:

```sh
git pull
./scripts/install.sh
```

Herdr reloads the mod by itself. Your plans, inspections and drafts stay.

## Uninstall

From a clone of the repository:

```sh
./scripts/uninstall.sh
```

It removes both skills and keeps your drafts, the versions you reviewed and your preferences. To delete those too, run `./scripts/uninstall.sh --purge`.

Plans and inspections in your projects stay in their `.architect` folders.

## If something goes wrong

**`architect: command not found`**
`~/.local/bin` is not on your `PATH`. Add this to `~/.zshrc` and open a new terminal:

```sh
export PATH="$HOME/.local/bin:$PATH"
```

**The install says "herdr-app is not on your PATH"**
The script needs Herdr's command line tool to check the mod. Make sure `herdr-app --version` works, then run `./scripts/install.sh` again.

**Your agent doesn't know the `architect` skill**
Run `architect setup` from that agent and read its notes: it prints where the skill went. Then start a new session.

**The Plan tab says "d2 was not found"**
Install d2, check that `d2 --version` works in a new terminal, and reopen the tab.

**The Plan tab says "No plan open"**
There is no `.architect/plan.md` in the folders of this space. Run `architect open` in the project that has the plan.

**The footer says "No agent linked"**
The plan was opened from outside an agent's terminal, for example from the command palette. You can still review it. Herdr asks which agent should get the review when you send it.

**Claude Code doesn't know `/inspect`**
Check that `~/.claude/skills/inspect/SKILL.md` exists, then start a new session. If you installed architect 0.1, run `./scripts/install.sh` (or `architect setup`) again to add it.

**Publish says "GitHub CLI not found" or "Sign in to GitHub"**
The Inspection tab publishes with the GitHub CLI and your own login. Run `brew install gh` and `gh auth login`, then press **Publish** again. Nothing was posted.

**The confirm says "The PR has new commits since this inspection"**
Your comments go on the version you inspected. To review the new commits too, cancel and ask the agent to run `/inspect <pr>` again.

**A diagram looks wrong or out of date**
Close the tab and run `architect open` again. It rebuilds everything from `plan.md`.

Still stuck? Run `herdr-app status`, which lists mod errors, and [open an issue](https://github.com/jordyvanvorselen/herdr-architect/issues) with the output. Check it for private project names first.
