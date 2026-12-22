import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { subscribe, post } from "../mods/architect/ui/bus.js";
import { readFileSync } from "node:fs";

const source = (name) => readFileSync(new URL(`../mods/architect/ui/${name}`, import.meta.url), "utf8");
const planTab = source("plan-tab.js"), inspectionTab = source("inspection-tab.js");

describe("messages from a popup or dialog to its tab", () => {
  test("wait until the tab collects them, because Herdr cancels file and gh calls started in the turn of a dialog that then closes", async () => {
    const inbox = subscribe("tab-1");
    let ran = false;
    const waiting = Promise.resolve(inbox.take()).then((msgs) => { ran = msgs.length > 0; });
    post("tab-1", { type: "publish" });
    await waiting;
    assert.equal(ran, false, "post() must not hand the message over in the dialog's own turn: Publish then hung with nothing posted");
    assert.deepEqual(inbox.take(), [{ type: "publish" }]);
    inbox.close();
  });

  test("the tab collects them in a timer it started itself, the only kind of turn whose calls outlive the dialog", () => {
    assert.match(planTab, /cx\.timer\.every\(INBOX_MS, \(cx\) => \{\s*for \(const msg of this\.inbox\.take\(\)\)/);
  });

  test("are collected once, in the order they were posted", () => {
    const inbox = subscribe("tab-2");
    post("tab-2", { type: "verdict" });
    post("tab-2", { type: "publish" });
    assert.deepEqual(inbox.take().map((m) => m.type), ["verdict", "publish"]);
    assert.deepEqual(inbox.take(), []);
    inbox.close();
  });

  test("reach every tab open on the same document, and none after it closed", () => {
    const a = subscribe("tab-3"), b = subscribe("tab-3");
    b.close();
    post("tab-3", { type: "comment" });
    assert.equal(a.take().length, 1);
    assert.equal(b.take().length, 0);
    a.close();
  });
});

describe("two tabs on one inspection", () => {
  test("an Inspection tab takes the published record on every load, because another tab can publish while its own inspection stays the same", () => {
    const load = inspectionTab.slice(inspectionTab.indexOf("  async load("), inspectionTab.indexOf("  useRecord("));
    const taken = load.indexOf("this.useRecord(recordText)"), unchanged = load.indexOf("text === this.text && diffText === this.diffText");
    assert.ok(taken > 0 && taken < unchanged, "a tab that skips the record keeps offering comments that are already on GitHub, and every press says the inspection changed");
  });
});

describe("a click on a diagram", () => {
  test("finds its object where the button went down, because no pointer move comes first after a view switch by key or in an unfocused window", () => {
    const press = source("diagram.js").split('.on_mouse_down("left", (e) => {')[1].split(".on_click(")[0];
    assert.match(press, /tab\.hover = objectAt\(e\.local_position\)/);
  });
});
