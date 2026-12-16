// The herdr-app command that opens the Plan tab (SPIKE.md 2: tab.new with the mod and its props).

export const MOD_NAME = "architect";

/** Props the Plan tab is opened with: the plan, the agent's terminal to send reviews to, the worktree. */
export function openProps({ plan, terminal = null, cwd }) {
  return { plan, terminal: terminal || null, cwd };
}

/** Arguments for `herdr-app` that open the Plan tab as a full tab. */
export function openTabArgs({ plan, terminal = null, cwd, name = "Plan" }) {
  return ["do", "tab.new", "--name", name, "--mod", MOD_NAME, "--props", JSON.stringify(openProps({ plan, terminal, cwd }))];
}
