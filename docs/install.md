# Install architect

This takes a few minutes. You end up with three things:

- the **Plan tab**, a mod in the Herdr desktop app
- the **`architect` command**, which your agent uses to check and open plans
- the **`architect` skill** for Claude Code, OpenCode, Pi and Hermes, whichever you have

## Before you start

| You need | Check it with | Get it |
|---|---|---|
| Herdr desktop app | `herdr-app --version` | [herdr.dev](https://herdr.dev) |
| Node 20 or newer | `node --version` | [nodejs.org](https://nodejs.org) or your package manager |
| d2 0.11 | `d2 --version` | [d2lang.com](https://d2lang.com/tour/install) or your package manager |
| librsvg (recommended) | `rsvg-convert --version` | your package manager (`librsvg`, or `librsvg2-bin` on Debian and Ubuntu) |

It does not matter how the tools were installed. architect looks on the `PATH`, then (in the Plan tab) on the `PATH` of your login shell, which covers version managers such as mise, then in the usual install folders.

Labels use Arial on macOS. Elsewhere fontconfig (`fc-match`) picks an installed sans-serif TrueType font, such as Liberation Sans, DejaVu Sans or Noto Sans. Without one, labels may not fit their boxes.

d2 draws the diagrams. librsvg keeps them sharp when you zoom in, and lets your agent look at its own diagrams as PNG files.

architect was tested with Herdr 0.1.21 and d2 0.11.0.

## 1. Install

### Let an agent do it

Ask an agent in a Herdr terminal:

```
Add the mod at https://github.com/jordyvanvorselen/herdr-architect, run its setup, and install its skill where you load your skills from
```

It reads [RECIPE.md](../RECIPE.md) and the files, copies the mod to `~/.config/herdr-app/mods/architect` and checks it. The setup links the `architect` command and adds the skill for the agents it knows. The agent then makes sure the skill is in its own skills folder, wherever that is. If it skipped the setup, run it yourself:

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
5. copies the skill to each agent you have (see the table below)
6. tells you if d2 or librsvg is missing, or if `~/.local/bin` is not on your `PATH`

If you already have a different skill or command called `architect`, the script leaves it alone and says so.

Keep the cloned folder: you need it to update. If you moved Herdr's home with `HERDR_APP_HOME`, the script uses that folder.

| Agent | The skill goes to | Moved with | Use it with |
|---|---|---|---|
| Claude Code | `~/.claude/skills/architect` | `CLAUDE_CONFIG_DIR` | `/architect` |
| OpenCode | `~/.config/opencode/skills/architect` | `OPENCODE_CONFIG_DIR`, `XDG_CONFIG_HOME` | `@architect` |
| Pi | `~/.pi/agent/skills/architect` | `PI_CODING_AGENT_DIR` | `/skill:architect` |
| Hermes | `~/.hermes/skills/architect` | `HERMES_HOME` | `/architect` |

An agent counts as present when its config folder exists. If you add one later, run `architect setup` again. Each Hermes profile has its own skills: run `architect setup` from inside the profile. Setup replaces an older copy of this skill, including changes you made to it; put your own rules in `~/.config/herdr-app/data/architect/AGENTS.local.md` instead.

Start a new agent session afterwards, so it finds the skill.

### Another agent

Any agent that runs in a Herdr terminal and can use the shell can write plans. Tell it:

> Run `architect guide`, read the file it prints, and write me a plan for …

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

## 3. Make your first plan

Go to a project in a Herdr terminal, start your agent and ask (`@architect` in OpenCode, `/skill:architect` in Pi):

```
/architect <what you want to build or fix>
```

The Plan tab opens when the plan is ready. [How to review it](../README.md#use-it) is in the README.

## Update

When a new version is out, the Plan tab shows a yellow label such as "0.3.0 available". Click it: an agent installs that release in a new tab, and the release notes open when it is done.

To update by hand: if an agent added the mod, ask it to update the mod from the same address and run the setup again. If you cloned the repository, run this in that folder:

```sh
git pull
./scripts/install.sh
```

Herdr reloads the mod by itself. Your plans and drafts stay.

## Uninstall

From a clone of the repository:

```sh
./scripts/uninstall.sh
```

This keeps your drafts, the versions you reviewed and your preferences. To delete those too, run `./scripts/uninstall.sh --purge`.

Plans in your projects stay in their `.architect` folders.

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

**A diagram looks wrong or out of date**
Close the tab and run `architect open` again. It rebuilds everything from `plan.md`.

Still stuck? Run `herdr-app status`, which lists mod errors, and [open an issue](https://github.com/jordyvanvorselen/herdr-architect/issues) with the output. Check it for private project names first.
