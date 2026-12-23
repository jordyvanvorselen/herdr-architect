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

# Manual test: updates (2 minutes)

Delete `~/.config/herdr-app/data/architect/updates-debug.json`, then open a plan with props `"debug":true,"simulate":"update"`.
No agent is started and nothing is installed.

| # | Do | Expect |
|---|---|---|
| U1 | Wait 3 s | The footer shows a filled yellow "99.0.0 available  Update" label, readable in a dark and a light theme. "What's New" opens once, in the background, with this version's notes |
| U2 | Click the label | A toast shows the task the agent would get; the label reads "Updating…" |
| U3 | Open the Plan tab with the same props in a space without a plan | The label sits at the bottom right |
