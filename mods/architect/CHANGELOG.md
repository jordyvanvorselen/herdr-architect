# Changelog

Notable changes to architect. Versions follow [semantic versioning](https://semver.org).

## 0.2.0 (2026-12-23)

- **See when an update is out.** The Plan tab shows a yellow label such as "0.3.0 available". Click it and an agent installs that release in a tab of its own. Your plans and drafts stay.
- **What's New.** After an update, a tab opens once with the notes of every version you skipped.
- To know about updates, the tab asks GitHub for architect's latest release at most once a day. Set Herdr's own updates to off to stop that.
- **Plans on another machine.** A Plan tab in a space on an SSH machine reads the plan there, and sends the review and `review.md` back there. Before, it looked for the path on your own computer and kept waiting. Diagrams are drawn on your computer, so d2 is needed there.
- **The skill works in OpenCode, Pi and Hermes too.** `architect setup` installs it for every agent it finds, not just Claude Code, and uninstalling removes it from each. With the install prompt, any other agent puts the skill in its own skills folder.
- **Works on Linux as well as macOS.** d2 and rsvg-convert are found however they were installed, including through mise and other version managers that only your shell knows about.
- Diagrams use an installed font found through fontconfig when macOS's Arial is not there.
- Install hints no longer assume Homebrew, and shortcuts show Ctrl instead of ⌘ outside macOS.
- Fixed: installing a missing tool and reopening the Plan tab was not enough to pick it up.

## 0.1.1 (2026-12-16)

- **Add it through Herdr.** The repository now follows the layout of Herdr's mod gallery, so an agent can add the mod from its address.
- **`architect setup`** links the command and installs the Claude Code skill. When the command is missing, an empty Plan tab shows how to run it.
- Installing no longer replaces another program called `architect`.
- Fixed: with Herdr zoomed in, diagrams ran past the edge of their column.
- Fixed: a revision saved while the review was still being sent wasn't counted as a new version, so its changes weren't marked.

## 0.1.0 (2026-12-16)

The first release.

- **Plan tab in Herdr.** Shows `.architect/plan.md` as a set of D2 diagrams in your Herdr theme, with zoom and pan.
- **Review in place.** Answer decisions and comment on boxes, arrows, views, steps and decisions. One button sends the review to the agent's terminal.
- **Versions.** After a review, the tab marks what is new, changed or removed in the next version.
- **The `architect` command.** `init`, `check`, `render`, `open` and `guide`.
- **Plan checks.** Find diagrams that don't compile, crowded views, unlabelled arrows and broken step dependencies.
- **Agent guide and Claude Code skill.** `/architect` for Claude Code. Other agents can follow `architect guide`.
- **Install and uninstall scripts.** Both leave other tools' files alone, and uninstalling keeps your drafts unless you pass `--purge`.
- **A warning before a review goes to a terminal without an agent,** because a shell could run the text as commands.