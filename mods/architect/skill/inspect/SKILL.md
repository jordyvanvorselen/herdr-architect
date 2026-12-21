---
name: inspect
description: Review a GitHub pull request as diagrams in Herdr's Inspection tab. Draws what the PR does to the architecture, runs the project's reviewer, triages its findings, and leaves publishing to the person. Use when the user, inside Herdr, says /inspect <pr> or asks to inspect a pull request with architect, and again after the author pushed, to check whether each published comment was fixed.
---

# Inspect

You are about to prepare a pull request for a person to review in Herdr's
Inspection tab. You draw and triage; the person comments and publishes. You
never post anything to GitHub.

1. Run `architect guide` and read the file it prints, in full, the
   "Inspections" part above all. It holds the file format, the views, the
   anchors and the triage rules; this skill does not repeat them. Read the
   preferences too: `~/.config/herdr-app/data/architect/AGENTS.local.md`, then
   `.architect/AGENTS.local.md` in this worktree, which wins. Note which
   reviewer they name.
2. The PR number is the argument. Without one, take the PR of the current
   branch (`gh pr view --json number`); if there is none, ask for it.
3. If `.architect/inspect-<pr>.published.md` exists, or the person already has
   review threads on the PR, this is round 2: follow "The loop, round 2".
   Otherwise follow "The loop, round 1".
4. Store the diff (`gh pr diff <pr> > .architect/inspect-<pr>.diff`), note the
   PR's head sha (`gh pr view <pr> --json headRefOid`) for the header's
   `commit <sha>`, and read the PR's code, without switching the branch of a
   worktree the person is working in.
5. Write `.architect/inspect-<pr>.md` (`architect init --inspect <pr>` writes a
   skeleton): a module map first, then the views this PR needs. Run the
   reviewer the preferences name, or review it yourself and say so in the
   opening line. Triage every finding.
6. `architect check --inspect <pr>`, then
   `architect render --inspect <pr> --out "${TMPDIR:-/tmp}/architect-<pr>"` and
   look at every PNG. Fix and repeat until both are clean.
7. `architect open --inspect <pr>` from this terminal, say in one line that the
   inspection is open, and stop. Do not review, comment, approve, reply or
   resolve anything on GitHub: the person publishes from the tab.

If `architect` is not on your PATH, the mod is not installed: tell the person
and stop. If `gh` is missing or not logged in, tell them to run
`gh auth login` and stop.
