// Which machine a Plan tab belongs to. A tab in a remote space runs its mod code on the person's own computer,
// with the props as the agent's machine wrote them: a path and a terminal that only mean something over there.

/** A terminal's address as this computer knows it: "t7" here, "work/t7" on the machine "work". */
export function addressOn(machine, terminal) {
  return machine && terminal ? `${machine}/${terminal}` : terminal || null;
}

/**
 * The machine (null: this computer) of the tab opened with `terminal` and `cwd`, from Herdr's live lists.
 * Herdr doesn't tell a mod which tab it is in, so this narrows down the machines that have a tab of `mod`.
 * `sure` is false when more than one is still possible and the shown space decided.
 */
export function locateMachine({ mod, terminal = null, cwd = null, spaces = [], panes = [], terminals = [] }) {
  const tabs = new Set(panes.filter((p) => p.mod === mod).map((p) => p.tab));
  const withTab = spaces.filter((s) => s.tabs.some((t) => tabs.has(t.id)));
  let machines = [...new Set((withTab.length ? withTab : spaces).map((s) => s.machine ?? null))];
  const narrow = (keep) => { const kept = machines.filter(keep); if (kept.length) machines = kept; };
  if (terminal && machines.length > 1) {
    const on = (m) => terminals.find((t) => t.address === addressOn(m, terminal));
    narrow((m) => !!on(m));
    if (cwd) narrow((m) => on(m)?.cwd === cwd);
  }
  if (machines.length === 1) return { machine: machines[0], sure: true };
  const active = spaces.find((s) => s.active)?.machine ?? null;
  return { machine: machines.includes(active) ? active : machines[0] ?? null, sure: false };
}
