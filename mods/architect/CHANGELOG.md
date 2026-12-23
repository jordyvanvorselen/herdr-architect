# Changelog

Notable changes to architect. Versions follow [semantic versioning](https://semver.org).

## 0.3.0 (2026-12-23)

Inspections: review a pull request as diagrams.

- **Inspection tab in Herdr.** `/inspect <pr>` has the agent draw what a pull request does to the architecture, run the reviewer your preferences name and triage what it finds. You keep, edit or dismiss its findings and comment on modules, files and classes.
- **Publish one GitHub review.** A confirm lists every comment and where it lands. architect posts them as one review with your own `gh` login, and nothing is left on the PR when a step fails. Every comment lands in the diff, so each one has a thread.
- **Round 2.** After the author pushed, `/inspect` again checks each published comment against the new commits. Follow up in the thread, accept, or let it go, and resolve the threads you consider settled.
- **Plan vs actual.** When a PR was built from an approved plan, the agent can show where it was built differently, what is missing and what was not planned.
- **Large pull requests** get an overview of modules with counts, a detail view per module that needs one, and a "set aside" box for generated code and migrations. Files are listed per module, and you can mark a module as seen.
- **Per-project preferences** in `.architect/AGENTS.local.md`, read after the global file. Name your reviewer skill there.
- **The `architect` command** checks, renders and opens inspections, `init --inspect <pr>` writes a starter, and `--inspect <pr>` is short for `.architect/inspect-<pr>.md`. `setup` installs the `/inspect` skill next to `/architect`.
- **Palette entry** "Architect: open inspection".
- **Inspections on another machine.** An Inspection tab in a space on an SSH machine reads the inspection there and publishes it with the `gh` on that machine. If the connection drops while publishing, the next Publish first checks what went out.
- The update label shows in the Inspection tab too.
- The Inspection tab goes online through `gh`: when you press Publish, and once to read your threads when round 2 opens. The agent uses `gh` to read the PR when it writes an inspection.
- Fixed: "Send anyway", "Approve anyway" and "Pick an agent" in the Plan tab could hang on "Sending…". Herdr cancels the work a dialog starts when that dialog closes, so the tab now does it itself.
- Fixed: `⌘↵` no longer adds a line break to the comment at the cursor.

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