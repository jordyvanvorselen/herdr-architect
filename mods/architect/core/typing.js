// What the person typed, as opposed to what the text box holds.

/**
 * The text to save when ⌘↵ submits a multi-line box: `before` (the text one change earlier) when the last change was only the
 * line break of that Enter, else `after`. `cursor` is where the cursor is after it.
 */
export function textBeforeSubmit(before, after, cursor) {
  const head = after.slice(0, cursor), tail = after.slice(cursor);
  const lineBreak = /\n[ \t]*$/.exec(head);
  if (!lineBreak) return after;
  const start = head.slice(0, lineBreak.index);
  const onlyTheBreak = before.length >= start.length + tail.length && before.startsWith(start) && before.endsWith(tail);
  return onlyTheBreak ? before : after;
}
