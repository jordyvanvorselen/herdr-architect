# architect

Your agent writes its plan as one Markdown file with D2 diagrams. This mod shows it in a **Plan** tab: a list of views on the left, the diagram in the middle, and the open decisions, your comments and the steps on the right. You answer, click a box to comment, and send one review back to the agent's terminal. When the agent revises the plan, the tab marks what is new since your review.

![architect](preview.png)

## Add it

1. Copy `mods/architect/` to `mods/architect/` in the Herdr home and run `herdr-app check` on it.
2. Ask the person if you may run `node ~/.config/herdr-app/mods/architect/bin/architect.mjs setup`. It links `~/.local/bin/architect` and copies the `architect` and `inspect` skills to the skills folder of every agent it finds: Claude Code, OpenCode, Pi and Hermes. Run it from the agent the person uses, so that it sees that agent's own config folder. It leaves another program or skill of those names alone. Without this step agents can't open plans or inspections.
3. Make sure the skills are where **you**, the agent doing this, load your user-level skills from: `<your skills folder>/architect/SKILL.md` and `<your skills folder>/inspect/SKILL.md`. You know that folder; the setup only knows the four agents above in their usual places. If they're not there, copy `mods/architect/skill/SKILL.md` and `mods/architect/skill/inspect/SKILL.md` to them. Leave a different skill of either name alone. If you don't support skills, tell the person to ask you to follow `architect guide`. Then tell them where the skills are, how to call them, and to start a new session.
4. It needs `d2` 0.11 and Node 20 or newer, installed any way you like. `rsvg-convert` (from librsvg) keeps diagrams sharp when zoomed. Inspections also need the GitHub CLI (`gh`), signed in.

It reads and writes outside its own folder: plans, reviews, inspections and their published records in the project's `.architect/`, and drafts in `data/architect/`. It runs `d2`, `rsvg-convert`, `git rev-parse`, `hc send`, `gh` and small file commands. It uses the network for `gh`, with the person's own login, when they press Publish in the Inspection tab, and to ask GitHub for the latest architect release, at most once a day and not when Herdr's updates are off. Clicking the update label starts an agent that installs that release. There are no keys to merge.

## What you see

- **The tab** has three columns over a 60px footer. All colors come from `theme()`.
- **Left, 248px (216 when the tab is narrower than 1180), `chrome`:** "PLAN" with the version in an accent pill and "since v1" after a revision; the title (16px) and goal (12.5px, `muted`); then the views. Each is a small-caps kind ("WHAT CHANGES") over its claim. The shown one sits on `selected`; a changed one has a yellow dot, a new one a green dot. The plan's path is at the bottom.
- **Middle, the rest, `background`:** the kind and "VIEW 1 OF 4", "Comment on view", previous and next; the claim (23px); after a revision a yellow-tinted banner "Since v1: 2 new"; the prose; the diagram in a rounded frame with zoom controls; a legend.
- **In the diagram** shape is the kind of thing and color is what happens to it: `new` is `ansi2`, `changed` `ansi3`, `removed` `ansi1` and dashed. Unchanged parts are grey.
- **Right, 336px (288 when narrow), `chrome`:** decisions as cards with a radio row per option and a green "recommended" pill; comments, numbered; steps with their pull request; risks.
- **Footer:** a dot and the name and status of the agent that opened the plan, the result of the checks, and one primary button.

## How it behaves

- Pointing at a box or an arrow outlines it in `accent`. Clicking it opens a comment popup at the pointer (380 × 248): ⌘↵ or Ctrl+↵ saves, Esc cancels. A commented object gets a numbered pin.
- Clicking a decision's option chooses it, again clears it. Clicking its question comments on it.
- Clicking a step selects it, shows its detail and outlines the parts it touches.
- `↓ ↑`, `j k` or `] [` change view; `= - 0`, ⌘- or Ctrl-scroll or pinch zoom; drag pans.
- A diagram opens fitted, but never with its text under 11px: then it opens at that scale and pans, with a fade and a hint.
- The button reads "Approve plan" until there is something to send, then "Send review · 1 decision, 1 comment". Sending writes `.architect/review.md`, keeps a snapshot and pastes the review with `hc send`.
- If the terminal runs no agent, a dialog asks first, because a shell would run the text as commands. If it's gone, a dialog lists the agents of the space.
- Approving with errors in the checks asks once. The checks never block.
- The first change to the plan after a send makes the next version. New and changed objects get dashed outlines with a tag.
- The agent's status dot: `working`, `blocked`, `done` and `idle` use the theme colors of those names; a terminal without an agent is `dim`.
- Drafts survive reloads and restarts. Nothing moves except small loading dots.

## Built from

- **Mod** `mods/architect/`: `main.js` picks a face by `props.kind`: the tab (none), `comment`, `pick-agent`, `confirm-approve`, `confirm-terminal`. `mod.json` has `"place": "none"` and two palette entries, "Architect: open plan" and "Architect: open inspection".
- **Tab props:** `plan` (absolute path), `terminal` (who gets the review), `cwd`. `architect open` runs `tab.new` with them.
- `core/`: plain modules without imports from Herdr or Node, shared with the command: the plan parser, checks, diff, review text, hit regions from d2's SVG, zoom and pan.
- `ui/`: the tab and dialogs. `bin/architect.mjs`: the command. `AGENTS.md`, `reference/`, `examples/`: the guide agents follow. `skill/`: the skills (`architect`, `inspect`) for Claude Code, OpenCode, Pi and Hermes.
- **herdr:** `props`, `theme`, `settings`, `agents`, `terminals`, `spaces`, `panes`, `hc`, `exec`, `notify`, `openOverlay`, `closeOverlay`, `watchFolder`, `nextCommand`, `checking`, `window`, `appHome`, `home`, `readTextFile`, `writeTextFile`, `run`, `knownAgents`, `updates`.
- **Pictures:** the theme and `d2/classes.d2` go in front of the view's source, `d2` makes an SVG, `image()` shows it at once and a PNG from `rsvg-convert` replaces it.

## Watch out

- The name `architect` is in the code: `ui/files.js`, `ui/style.js`, `ui/plan-tab.js`, `core/open.js`, `mod.json`, and the link check in `bin/architect.mjs`. If it's taken, change all of them.
- `on_size_change` and pointer positions are window pixels. Divide by `settings().zoom`, or the diagram runs past its column when Herdr is zoomed.
- `image()` caches by path and only loads from Herdr's home, so every render gets a new name there.
- Never write into the mod's folder while it runs: that reloads it.
- d2's embedded fonts are ignored by `image()` and `rsvg-convert`. Measure and draw with the same installed font (Arial on macOS, else what `fc-match` finds).
- An agent can save its revision before `hc send` returns. Compare versions again after the send.
- One plan per worktree. Tested on macOS and Linux.

## Done when

- `herdr-app check` passes, and `architect check` on `examples/async-export/plan.md` prints "No problems."
- `architect open` on a copy of that plan shows four views, and the diagram stays inside its frame with Herdr's zoom at 1 and at 1.2.
- Choosing an option and commenting on a box changes the button to "Send review · 1 decision, 1 comment".
- Sending from a plan opened by an agent puts the review in its terminal and in `.architect/review.md`.
- Sending from a plan opened by a plain shell asks first.
- Adding a box to the plan after that shows "v2", "Since v1: …" and a dashed outline tagged "new".
