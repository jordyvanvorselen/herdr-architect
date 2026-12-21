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
| I16 | Open the Plan vs actual view | Right column is "Drift": plan version and approval date, "This PR: steps …", the tally ✓ ~ ✗ +; cards under Missing, Built differently, Unplanned; "As planned" collapsed; decisions with honoured / not honoured. In the diagram a missing part has a dashed red outline, an unplanned one a heavy purple border, every judged part a tag that covers no label; the legend names the four verdicts |
| I17 | Click a drift card, then press n, y, x | The object is outlined; n moves to the next card; y turns it into "Will comment" (footer "1 AI kept"), x dismisses; Publish lists the kept drift item like any comment |
| I18 | Click "Comment" on a drift item that has no finding (or on a box) | The comment popup for that object opens; the comment lands like any other |
| I19 | Open the round-2 inspection | Rail: "Round 2", "3 commits since your review"; right column "Published in round 1" with the tally, Not fixed and Disputed first, Fixed as stated collapsed with "1 to resolve · show" |
| I20 | Press n, then f; type a reply, ⌘↵ | The card shows "Your follow-up"; footer "1 follow-up · …"; reopening (f or the button) edits it, Remove withdraws it |
| I21 | On a disputed card press a (or click Let it go); on a fixed-differently card click Accept | Pressed state; "Resolve the thread when you publish" ticked under it; footer counts the threads to resolve; a second press undoes it |
| I22 | Open Fixed as stated, untick "Resolve the thread…" | Footer count drops by one; Approve stops being the default |
| I23 | Press Publish | The confirm lists the reply and the threads to resolve; C4 (others) is unticked and disabled with "Started by …"; the C4 card in the column now says it can't be resolved here, and the footer stops counting it |
| I24 | Publish in the dialog | Toast and strip; the column's top card reads "Round 2 published" with View on GitHub and "What's next"; sent follow-ups read "Follow-up sent", resolved threads "Resolved on GitHub"; the button reads "Round 2 published" |
| I25 | Round transition: publish round 1 on `inspect-small`, then copy `inspect-round2/inspect-412.md` and `.diff` over it | Without touching the tab: strip "Round 2 is here", the tab lands on Review vs actual, rail dots on both views, no selection or kept finding from round 1 left, the publish button reads "Publish round 2 · …" |
| I26 | With the confirm or a popup open, close the tab | The dialog or popup closes with it |
