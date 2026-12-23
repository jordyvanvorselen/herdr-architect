# Manual test: the Plan tab (5 minutes)

Things only a person can check: pointer, keyboard and gestures. Everything else was verified by screenshot (`spike/shots/p2-*.png`).

Setup (30 s): in a scratch folder, `architect init`, paste `test/fixtures/csv-export/plan.md` over `.architect/plan.md`.
Start a throwaway receiver in a terminal tab: `cat -v`. In that tab run `echo $HC_TERMINAL_ID`, then from the scratch folder
`HC_TERMINAL_ID=<that id> architect open`.

| # | Do | Expect |
|---|---|---|
| 1 | Move the pointer over "Export worker", then over the "enqueues export" label, then over the empty canvas | An accent outline follows the box, then the edge label; it disappears on empty canvas and when the pointer leaves the diagram. Pointer turns into a hand over objects |
| 2 | Click "Export worker" | A popup opens at the pointer: "Comment", the target line, a focused text box (type straight away) |
| 3 | Type two lines (Enter between them), press ⌘↵ | Popup closes; the comment appears under Comments as #1 and a "1" pin sits on the box's top-right corner; footer reads "Send review · 0 decisions, 1 comment" |
| 4 | Click the comment card, change the text, click Save; open it again and click Delete | Text updates in place; Delete removes card and pin |
| 5 | Click the "×" on a comment card | Only that comment goes; the popup does not open |
| 6 | Click an option of D1, then the same option again | First click highlights it (accent border, filled radio, "1 of 2"); second click clears it |
| 7 | Click D2's question text | Comment popup for "D2 …" |
| 8 | Click step 5, with the right column scrolled to the top | Row expands and the column scrolls so its detail is fully in view above the footer; its touched objects get accent outlines. Clicking the row does not open a popup; "Comment on step" does |
| 9 | ⌘-scroll or pinch over the diagram, then drag it, then plain-scroll | Zooms around the pointer; % in the toolbar changes; after ~0.3 s the picture sharpens. Drag pans, edges never leave the frame. A click right after a drag does not open a popup |
| 10 | Click "65%" in the toolbar; then +/−; then focus the tab and press = - 0 ↑ ↓ | Fit restores; buttons zoom; keys zoom and switch views |
| 11 | Open "What order" (view 3) | It opens readable (about 69 %), aligned left, with a fade on the right and "Drag or shift-scroll for more →". Drag left, shift-scroll, or swipe sideways: it pans to the end, the fade and arrow move to the left. A plain vertical wheel still scrolls the column. "−" zooms out until the whole chain fits |
| 12 | Plain-scroll over the diagram at fit, in a long view | The centre column scrolls (the diagram does not swallow the wheel) |
| 12b | Make a step touch an id no view has (`- touches: ghost`), save, then click Approve plan | Footer shows "1 error in checks" next to the button; Approve asks "Approve vN with 1 error in checks?"; Cancel sends nothing, "Approve anyway" (or Enter) sends the approval |
| 13 | Click "Send review" | `cat` is not an agent, so a dialog says "No agent is running in that terminal". Esc closes it and sends nothing; Enter opens the agent picker (Esc again). Click "Send review" once more and choose "Send anyway": toast "Review of v1 sent"; the `cat -v` tab shows the review as one paste; `.architect/review.md` holds the same text; button reads "Review of v1 sent" |
| 14 | Edit plan.md (rename a node, add one) and save | Within a second: "v2 since v1", a dot on the view in the rail, banner "Since v1: …", dashed outlines with new/changed tags |
| 15 | Close the receiver tab, add a comment, click Send review | Footer says the agent is gone; a dialog lists the agents of this space; Esc closes it without sending (do not pick an agent you care about) |
| 16 | Break a d2 block (delete a closing brace) and save | That view shows "This view does not compile" with d2's message and plan.md line; other views still render; footer shows 1 error, clicking it opens the checks panel |
| 17 | Quit and reopen Herdr (or edit any mod file) | The tab reopens on the same view with the same version, draft comments and chosen options |
| 18 | From another computer, open this machine's space and its Plan tab | The plan shows, the rail says "on <machine>", and the footer names the agent. An edit on the machine shows within about 3 s. Send review: the agent gets it and `.architect/review.md` appears on the machine. Cut the connection: the plan stays, and the rail says it can't be read |

# Manual test: the Inspection tab (5 minutes)

Setup: copy `mods/architect/examples/inspect-rate-limiter/*` into `<scratch>/.architect/`, then from `<scratch>` run
`herdr-app do tab.new --name "PR #214" --mod architect --props '{"plan":"<scratch>/.architect/inspect-214.md","cwd":"<scratch>","debug":true,"simulate":"fake-gh"}'`.
The fake gh posts nothing. Never press Publish on a real PR as part of this test.

| # | Do | Expect |
|---|---|---|
| I1 | Click "RateLimiter" in the diagram | The column shows "Showing gateway.limiter" with its findings only; the popup reads "Comment on RateLimiter", lands on gateway/limiter/limiter.go with a few code lines |
| I2 | Type a comment, ⌘↵ | Popup closes; "Mine" gets card #1 with "Lands on …"; a pin on the box; footer "1 mine · …" and "Publish review · 1 comment" |
| I3 | Click the "Lands on" row of a module with several files, pick another file, save | The card's "Lands on" names the picked file; reopening shows it chosen |
| I4 | Focus the tab, press n, n, p | The selection moves through findings, the view switches to the one with the object, the object is outlined, the column scrolls to the card |
| I5 | Press y, then x on the next | First is "Kept", the next "Dismissed", selection moves on; badges and footer counts change at once; nothing shifts in the card |
| I6 | Click Kept again | Back to undecided ("Keep"), "to decide" goes up by one |
| I7 | Press e on a finding, change the text, "Save and keep" | Card shows "edited" and "Kept"; reopen, "Use the agent's text" restores it |
| I8 | Open "Not real (1)", then close it | The not-real card shows dimmed as Dismissed; the group collapses again |
| I9 | Click the ▾ beside Publish, choose Request changes, then click outside the menu | Menu closes on choice; clicking elsewhere also closes it |
| I10 | Press Publish | Button shows progress, then the confirm lists every comment with AI/yours, path, where and text. Esc closes it and nothing happens; Publish again, then Publish in the dialog |
| I11 | Double-click Publish in the dialog | One review only (one success strip, one toast) |
| I12 | Reopen the tab with `"fail":"signed-out"` in the props and press Publish | Red strip "Sign in to GitHub" with `gh auth login` and Try again |
| I13 | Delete `.architect/inspect-214.diff` | Within a second the column shows "The stored diff is missing" with the gh command; popups say where they land once the diff is stored |
| I14 | Quit and reopen Herdr | Same view, kept/dismissed findings, comments, seen marks and verdict |
| I15 | Command palette: "Architect: open inspection" in a space with two inspections | A list with PR number and title; clicking one opens it |

# Manual test: Plan vs actual and round 2 (5 minutes)

Setup as above, with the fake gh. For Plan vs actual use `examples/inspect-rate-limiter` (or `test/fixtures/inspect-plan-vs-actual`
with a `- plan:` line and two `- decision` lines added under its Plan vs actual view). For round 2 use `test/fixtures/inspect-round2`;
add `"others":["C4"]` to the props to have the fake gh say someone else started C4. Never press Publish on a real PR.

| # | Do | Expect |
|---|---|---|
| I31 | From another computer, open a space on this machine and its Inspection tab (use a throwaway PR), then publish | The rail says "on <machine>"; an edit or a new diff shows within about 3 s; the review is posted by that machine's `gh` login and `.published.md` appears there. Cut the connection: the inspection stays, the rail says it can't be read, and Publish says "Can't reach <machine>" |
| I16 | Open the Plan vs actual view | Right column is "Drift": plan version and approval date, "This PR: steps …", the tally ✓ ~ ✗ +; cards under Missing, Built differently, Unplanned; "As planned" collapsed; decisions with honoured / not honoured. In the diagram a missing part has a dashed red outline, an unplanned one a heavy purple border, every judged part a tag that covers no label; the legend names the four verdicts |
| I17 | Click a drift card, then press n, y, x | The object is outlined; n moves to the next card; y turns it into "Will comment" (footer "1 AI kept"), x dismisses; Publish lists the kept drift item like any comment |
| I18 | Click "Comment" on a drift item that has no finding (or on a box) | The comment popup for that object opens; the comment lands like any other |
| I19 | Open the round-2 inspection | Rail: "Round 2", "3 commits since your review"; right column "Published in round 1" with the tally, Not fixed and Disputed first, Fixed as stated collapsed with "1 to resolve · show" |
| I20 | Press n, then f; type a reply, ⌘↵ | The card shows "Your follow-up"; footer "1 follow-up · …"; reopening (f or the button) edits it, Remove withdraws it |
| I21 | On a disputed card press a (or click Let it go); on a fixed-differently card click Accept | Pressed state; "Resolve the thread when you publish" ticked under it; footer counts the threads to resolve; a second press undoes it |
| I22 | Open Fixed as stated, untick "Resolve the thread…" | Footer count drops by one; Approve stops being the default |
| I23 | Before pressing anything, let C4 go; then press Publish | The C4 card already says why it can't be resolved here (threads are read quietly when round 2 opens) and the footer doesn't count it; the confirm lists the reply and the threads to resolve, C4 unticked and disabled with "Started by …". With gh missing or offline the cards show no reasons until the first Publish press, which says what is wrong |
| I24 | Publish in the dialog | Toast and strip; the column's top card reads "Round 2 published" with View on GitHub and "What's next"; sent follow-ups read "Follow-up sent", resolved threads "Resolved on GitHub"; the button reads "Round 2 published" |
| I25 | Round transition: publish round 1 on `inspect-small`, then copy `inspect-round2/inspect-412.md` and `.diff` over it | Without touching the tab: strip "Round 2 is here", the tab lands on Review vs actual, rail dots on both views, no selection or kept finding from round 1 left, the publish button reads "Publish round 2 · …" |
| I26 | With the confirm or a popup open, close the tab | The dialog or popup closes with it |
| I27 | Before touching any finding, read the footer of `inspect-rate-limiter` | "… · 1 not real", never "1 dismissed"; dismissing a finding yourself adds "1 dismissed" |
| I28 | Comment on a symbol whose declaration is not in the diff (pick a symbol anchor outside the hunks) | Popup and confirm say "Lands on the file: the declaration of X is not in the diff"; the confirm shows your text word for word, without "About …" |
| I29 | Write a comment of 20 lines, press Publish | The confirm shows its first lines and "Show all · 12 more lines"; one click shows the rest, "Show less" folds it |
| I30 | In the confirm, type in the summary and press Enter | Nothing is published; ⌘↵ (also shown on the button) publishes |
| I31 | Open the confirm, then edit the inspection file (or a comment) so a posted text changes, then press Publish | Nothing is posted; strip "The inspection changed while this was open. Review it again."; the confirm opens again with the new text |
| I32 | Dismiss one finding, publish | After publishing: the dismissed finding stays dismissed, no "to decide" pill, y/x do nothing on a published finding |
| I33 | Covered by `test/publish.test.mjs` and `test/publisher.test.mjs` ("S4"); on a real PR see "Before the first real publish" | When the record or the draft can't be saved after a post, the toast says the review is on GitHub and what wasn't saved; Publish then reads "Record the last publish" and records it without posting again |

# Manual test: updates (2 minutes)

Delete `~/.config/herdr-app/data/architect/updates-debug.json`, then open a plan and an inspection with props `"debug":true,"simulate":"update"`.
No agent is started and nothing is installed.

| # | Do | Expect |
|---|---|---|
| U1 | Wait 3 s | Both footers show a filled yellow "99.0.0 available  Update" label, readable in a dark and a light theme. "What's New" opens once, in the background, with this version's notes |
| U2 | Click the label | A toast shows the task the agent would get; the label reads "Updating…" |
| U3 | Open the Plan tab with the same props in a space without a plan | The label sits at the bottom right |

# Before the first real publish (about an hour, needs a person)

**This must pass before you rely on Publish for real reviews.** The tests above use the fake gh; this one runs the real
GitHub calls (`docs/internal/SPIKE-INSPECT.md`, M1–M12) against a throwaway repository and PR. Record GitHub's exact
messages where a row asks for them. When you are done, delete the scratch repository.

Setup (10 min), in a folder outside this repository:

1. `gh repo create architect-scratch --private --clone`, then `cd architect-scratch`. Add and push to `main`: a source file
   of about 60 lines (`app.js`), a second one (`util.js`), one to delete (`old.js`), one to rename (`name.js`) and a small PNG.
2. `git switch -c change`: change a few lines in the middle of `app.js` and `util.js`, `git rm old.js`, `git mv name.js renamed.js`
   with a one-line edit, replace the PNG. Push and `gh pr create --fill`. This is PR A, your own PR.
3. A second GitHub account (or a colleague) for the rows marked **2nd**: invite it with read access
   (`gh api -X PUT repos/<you>/architect-scratch/collaborators/<login> -f permission=read`, accept the invite as that account).
   As that account, open PR B on a branch of its own with a similar change, and leave one line comment on PR A from github.com.
4. Open the scratch repository as a Herdr space. Start Herdr from the Dock, not from a terminal, so the mod sees the GUI `PATH`
   and the keychain login (M10).
5. An inspection for the PR: run `/inspect <n>` in an agent in that space. Or copy `mods/architect/examples/inspect-rate-limiter/inspect-214.md`
   to `.architect/inspect-<n>.md` and fix it by hand: the title `# PR #<n>: …`, the header's `commit` (`gh pr view <n> --json headRefOid -q .headRefOid`),
   the stored diff (`gh pr diff <n> > .architect/inspect-<n>.diff`) and the anchors, so they name files of this PR. `architect check --inspect <n>`
   must be clean; then `architect open --inspect <n>`. No `simulate` prop: this tab talks to GitHub.

Before each Publish, read the confirm: every comment shows its full text, its path and where it lands, not a shortened line.

| # | Do | Expect |
|---|---|---|
| M1 | PR A, round 1: keep one finding on a changed line, write one comment on a module and land it on `util.js` as a file comment. Verdict Comment, empty summary. Publish | The confirm shows both comments in full. On github.com: one review by you, two threads; the file comment sits at the file header of `util.js`, the line comment on its line. `.architect/inspect-<n>.published.md` lists both with thread ids. No `.publishing` file left |
| M2 | Edit the inspection: point a finding's anchor at a line of `app.js` outside every hunk and keep it. Then add a made-up hunk for line 900 to the stored diff, anchor the finding there, add a second comment, Publish | First: the confirm says "Lands on the file: line … is not in the diff". Second: "A comment's line is not in the diff" and nothing is posted, not the second comment either. GitHub gives no message: it answers `thread: null` without an error. No pending review is left |
| M3 | Quit Herdr (⌘Q) right after pressing Publish in the confirm, while the strip shows progress. Look at `.architect/inspect-<n>.publishing` | The file is there. Reopen Herdr and press Publish: within 3 minutes of the quit it says "A publish is already running for this pull request … clears by itself within 3 minutes"; after that it goes on. Either the confirm says "Your last publish did go out" with **Record it** (the review was submitted before the quit; on github.com it shows once; Record it posts nothing and brings the tab and `published.md` up to date), or it warns "An unfinished publish from earlier is removed first. Only you could see it." (the pending review is deleted, then the new review goes out once). Never two copies of the same comments. Repeat until you have seen both, or fail step 2 with a bad path to force the second |
| M3b | Make Architect's own pending review stay behind (quit as in M3, before submit), then on github.com add a comment of your own to that pending review. Reopen and press Publish | Architect does not delete it: the confirm shows "You have an unsubmitted review on GitHub" and Publish stays off. Your hand-added comment is still in the pending review on github.com. Submit or discard it there; Publish then works |
| M4 | On github.com start a review on PR A by hand (add a line comment with "Start a review", don't submit). Press Publish in the tab | "You have an unsubmitted review on GitHub … Architect leaves it alone." Nothing posted; your pending review on github.com is untouched. Discard it there afterwards |
| M5 | After M1, compare the thread ids in `published.md` with `gh api graphql` (the read-only query in SPIKE-INSPECT.md) | Same ids, so round 2 can reply and resolve |
| M6 | Push a commit to PR A that fixes one comment, reply on github.com as the author. Run `/inspect <n>` again (round 2). Write a follow-up on one card, leave "Resolve the thread…" pre-ticked on the fixed one, Publish | The follow-up appears inside its thread on github.com, not as a loose comment; the ticked thread shows Resolved. The 2nd account's thread is listed as "Started by …", unticked and disabled (**2nd**) |
| M7 | PR A (your own): choose Approve, Publish; then Request changes, Publish | Both refused with "Not on your own pull request" (record GitHub's messages); Comment works |
| M8 | **2nd**: `gh auth switch` to the read-only account, inspect PR A or B from it, publish a comment, then in round 2 try to resolve that thread | The thread reads `viewerCanResolve: false`; the tab disables resolving it and says why. Switch back afterwards |
| M9 | **2nd** (someone else's PR): on PR B choose Request changes with no comment kept and an empty summary | The confirm asks for a summary line ("Say what to change"). If GitHub accepts an empty body, note that; the confirm must still be right |
| M10 | Every row runs through Herdr started from the Dock. Then `gh auth logout`, press Publish; `gh auth login` again | All calls work without a terminal. Logged out: red strip "Sign in to GitHub" with `gh auth login` and Try again; after logging in, Try again publishes |
| M11 | Land one file comment on `old.js` (deleted), one on `renamed.js`, one on the PNG. Publish | Each lands at its file's header on github.com, or the tab names the one GitHub refuses with its message (record which) |
| M12 | A separate PR C that adds one file of 25,000 lines (`seq 1 25000 > big.txt`). Publish a line comment on it, then a file comment. And a PR D with more than 300 files: run `gh pr diff` | GitHub takes no line comment on a file that large: "A comment's line is not in the diff", nothing posted; the file comment works. `gh pr diff` on PR D fails with HTTP 406 "exceeded the maximum number of files (300)" |
| S3 | Open the confirm, then (in an editor or the agent) change the inspection file and save while it is still open. Press Publish in the confirm | Nothing is posted. "The inspection changed while this was open. Review it again." and the confirm reopens with the new content |
| G8 | Open the same inspection in two tabs (`architect open --inspect <n>` twice). Press Publish in the first and, while its strip shows progress, press Publish in the second | The second says "A publish is already running for this pull request" and posts nothing; on github.com the review appears once |
| G1 | Write a comment that starts with an indented code line and ends with spaces and a blank line. Publish | On github.com the comment keeps the indentation (it renders as a code block); the confirm showed the same |
| G5 | Make a leftover as in M3b but open the confirm first (it says the unfinished publish is removed first), then add a comment to that pending review on github.com, then press Publish in the confirm | "You have an unsubmitted review on GitHub"; your comment is still there; nothing was deleted or posted |

Afterwards: `gh repo delete <you>/architect-scratch --yes` (needs `gh auth refresh -s delete_repo` once), and remove the 2nd account's
collaborator access if it was a real person's account.

# Last run: 2026-12-22

Run by an agent in a separate Herdr (own `HERDR_APP_HOME`, own core through `HC_SOCKET`), with real mouse and key events sent to
that window only, against a private throwaway repository on github.com.

- **Passed on real GitHub:** M1, M2, M3 (both outcomes), M3b, M4, M5, M6, M10, M11, M12, S3, G1, G5, G8. M7: the tab offers Comment
  only; GitHub's own words are "Review Can not approve your own pull request" and "Review Can not request changes on your own pull request".
- **Passed with the fake gh:** I1-I3, I5 (Keep and Dismiss by mouse), I6-I11, I13, I15, I16, I19, I20, I23-I25, I29, I30; the light theme.
- **Passed in the Plan tab:** 3, 6, 7, 8, 12b (the terminal dialog), 13, 14, 16.
- **Still needs a person:** M8 and M9 (a second GitHub account), and the plain-key shortcuts (I4, I5, I17, I20-I21 by key, row 10):
  Herdr passes those to a tab only while its window is active.
- Reading a covered window: `herdr-app shot` returns the last drawn frame, which can be older than what the tab knows.
