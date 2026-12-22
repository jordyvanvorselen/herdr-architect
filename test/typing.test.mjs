import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { textBeforeSubmit } from "../mods/architect/core/typing.js";

describe("saving a comment with ⌘↵", () => {
  test("drops the line break the text box adds at the cursor for that Enter, because comments are posted exactly as typed", () => {
    assert.equal(textBeforeSubmit("before after", "before \nafter", 8), "before after", "cursor in the middle");
    assert.equal(textBeforeSubmit("done", "done\n", 5), "done", "cursor at the end");
    assert.equal(textBeforeSubmit("  code", "  code\n  ", 9), "  code", "with the indent of the line above");
    assert.equal(textBeforeSubmit("keep this word", "keep \n word", 6), "keep this word", "a selection that Enter replaced comes back");
  });

  test("keeps line breaks the person typed", () => {
    assert.equal(textBeforeSubmit("one\n", "one\n\n", 5), "one\n");
    assert.equal(textBeforeSubmit("a\nb", "a\nbc", 4), "a\nbc", "the last change was not a line break");
    assert.equal(textBeforeSubmit("x", "one\ntwo\n", 8), "one\ntwo\n", "more changed than one line break");
  });
});
