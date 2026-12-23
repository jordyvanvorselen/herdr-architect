---
name: architect
description: Write an architecture plan as diagrams and get it reviewed in Herdr's Plan tab before implementing. Use when the user, inside Herdr, asks for a plan, a design, an architecture proposal, or "show me how you would build this" before any code is written.
---

# Architect

You are about to propose a design for a person to review in Herdr's Plan tab,
not to write code yet.

1. Run `architect guide` and read the file it prints, in full, before you
   write anything. It holds the plan format, the visual vocabulary and the
   rules; this skill does not repeat them. Read
   `~/.config/herdr-app/data/architect/AGENTS.local.md` too if it exists.
2. Read the code the plan touches, so every name in a diagram is one the
   person can find.
3. Write `.architect/plan.md` in the worktree, following the guide.
4. `architect check`, then `architect render --out "${TMPDIR:-/tmp}/architect"`
   and look at every PNG with your image or file reading tool. Fix and repeat
   until both are clean.
5. `architect open`, run with your own shell tool from the worktree so the
   review comes back to this terminal. Say in one line that the plan is open
   for review, and stop. Do not implement anything.
6. When the review arrives, read `.architect/review.md`, revise the same
   `plan.md` (only what the review asked), and repeat from step 4.
7. On approval, implement the steps in order, one PR group at a time.

If `architect` is not on your PATH, the mod is not installed: tell the person
and stop instead of writing the plan somewhere else.
