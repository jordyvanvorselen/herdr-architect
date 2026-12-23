# Contributing

Bug reports, ideas and pull requests are welcome. For anything larger than a small fix, open an issue first, so we can agree on the approach before you put time into it.

## Report a bug

Use the [bug report form](https://github.com/jordyvanvorselen/herdr-architect/issues/new?template=bug.yml). A small `plan.md` or `inspect-<pr>.md` (with its `.diff`) that shows the problem helps the most. Remove private names from plans, logs and screenshots before you post them.

## Set up

You need Node 20 or newer, the Herdr desktop app, d2 and librsvg. Working on publishing also needs the GitHub CLI. There are no npm packages to install.

```sh
npm test             # unit tests; the ones that draw diagrams use your local d2
./scripts/sync.sh    # copy the mod to Herdr, which reloads it
```

Herdr doesn't reload a mod that is a symlink, so run `sync.sh` after each change.

## Where things are

| Folder | What it holds |
|---|---|
| `mods/architect/core` | Logic shared by the tabs and the command line, including the GitHub calls, described as data. Plain JavaScript: no imports from Herdr or Node. |
| `mods/architect/ui` | The Plan and Inspection tabs and their dialogs |
| `mods/architect/bin` | The `architect` command |
| `mods/architect/AGENTS.md`, `reference`, `examples` | The guide that agents follow, for plans and inspections |
| `mods/architect/skill` | The skills `architect setup` installs for Claude Code, OpenCode, Pi and Hermes: `architect` in `SKILL.md`, `inspect` in `inspect/` |
| `docs/internal` | The spec, design notes and the manual test |

## Before you open a pull request

- Run `npm test`. New behaviour in `core` needs a test.
- Put the reason for a rule in the test's name instead of in a code comment. Keep comments for workarounds a test can't explain.
- Don't add dependencies. The project has none, and that keeps installing simple.
- Never post to a real pull request from a test. The Inspection tab has a fake GitHub for that; [MANUAL-TEST.md](docs/internal/MANUAL-TEST.md) shows how to open it.
- If you changed a tab, go through the steps in [MANUAL-TEST.md](docs/internal/MANUAL-TEST.md) that your change touches, and add a screenshot.
- If you changed the plan or inspection format or a check, update `mods/architect/AGENTS.md` too, because agents learn the format from it.
- Bump the version with `npm version patch --no-git-tag-version` (or `minor`, `major`) and describe the change under that version in `mods/architect/CHANGELOG.md`. CI fails without a higher version, and merging to `main` releases it.
- Start commit messages with `feat:`, `fix:`, `docs:`, `test:` or `chore:`.

Contributions are released under the [MIT license](LICENSE).
