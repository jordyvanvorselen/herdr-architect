// Messages from this mod's popups and dialogs to the Plan tab that opened them.
// Module scope is shared by every copy of the mod (AGENTS.md "A mod"), so a popup copy can leave
// its result for the tab copy, which collects it in a turn of its own (test/tabs.test.mjs says why).

const subscribers = new Map(); // key -> Set<subscriber>

export function subscribe(key) {
  const sub = { queue: [] };
  if (!subscribers.has(key)) subscribers.set(key, new Set());
  subscribers.get(key).add(sub);
  return {
    /** The messages left since the last call, oldest first. */
    take() {
      return sub.queue.splice(0);
    },
    close() {
      subscribers.get(key)?.delete(sub);
    },
  };
}

/**
 * Shared data a dialog reads while it is open (the publish confirm reads what the tab fetched from GitHub), by key.
 * Held in module scope like the subscribers; the tab replaces or drops it.
 */
const shelf = new Map();

export function stash(key, value) {
  if (value == null) shelf.delete(key); else shelf.set(key, value);
}

export function unstash(key) {
  return shelf.get(key) ?? null;
}

export function post(key, message) {
  for (const sub of subscribers.get(key) ?? []) sub.queue.push(message);
}
