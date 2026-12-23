import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { addressOn, locateMachine } from "../mods/architect/core/machine.js";

const space = (machine, id, active = false) => ({ id: addressOn(machine, id), machine, active, tabs: [{ id: addressOn(machine, id + "-tab") }] });
const planPane = (machine, id) => ({ mod: "architect", terminal: null, tab: addressOn(machine, id + "-tab") });
const find = (o) => locateMachine({ mod: "architect", terminal: "t15k", cwd: "/home/me/app", ...o });

test("a terminal on another machine is addressed through that machine, and one here stays bare", () => {
  assert.equal(addressOn("work", "t7"), "work/t7");
  assert.equal(addressOn(null, "t7"), "t7");
  assert.equal(addressOn("work", null), null);
});

describe("the machine of a Plan tab", () => {
  const here = space(null, "s1", true), work = space("work", "s2"), vps = space("vps", "s3");

  test("the only machine with a Plan tab is the one, whichever space is shown and even when its agent is gone", () => {
    assert.deepEqual(find({ spaces: [here, work], panes: [planPane("work", "s2")] }), { machine: "work", sure: true });
    assert.deepEqual(find({ spaces: [here, work], panes: [planPane(null, "s1")] }), { machine: null, sure: true });
  });

  test("with Plan tabs on several machines, the terminal that opened the plan tells them apart", () => {
    const panes = [planPane(null, "s1"), planPane("work", "s2"), planPane("vps", "s3")];
    const spaces = [here, work, vps];
    assert.deepEqual(find({ spaces, panes, terminals: [{ address: "t1" }, { address: "work/t15k" }] }), { machine: "work", sure: true });
    assert.deepEqual(find({ spaces, panes, terminals: [{ address: "t15k" }, { address: "work/t1" }] }), { machine: null, sure: true });
  });

  test("when two machines have a terminal of that name, the folder it runs in decides", () => {
    const panes = [planPane(null, "s1"), planPane("work", "s2")];
    const terminals = [{ address: "t15k", cwd: "/home/me/other" }, { address: "work/t15k", cwd: "/home/me/app" }];
    assert.deepEqual(find({ spaces: [here, work], panes, terminals }), { machine: "work", sure: true });
  });

  test("without any evidence the shown space decides, and the answer says it is not sure", () => {
    const spaces = [{ ...here, active: false }, { ...work, active: true }];
    assert.deepEqual(find({ spaces, panes: [planPane(null, "s1"), planPane("work", "s2")] }), { machine: "work", sure: false });
  });

  test("before Herdr has any space to look at, this computer is assumed but not sure", () => {
    assert.deepEqual(find({}), { machine: null, sure: false });
  });
});
