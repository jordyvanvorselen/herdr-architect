// Messages from this mod's popups and dialogs to the Plan tab that opened them.
// Module scope is shared by every copy of the mod (AGENTS.md "A mod"), so a popup copy can hand
// its result to the tab copy, whose task wakes on the promise and redraws with its own cx.

const subscribers = new Map(); // key -> Set<subscriber>

export function subscribe(key) {
  const sub = { queue: [], wake: null, closed: false };
  if (!subscribers.has(key)) subscribers.set(key, new Set());
  subscribers.get(key).add(sub);
  return {
    next() {
      if (sub.queue.length) return Promise.resolve(sub.queue.shift());
      return new Promise((resolve) => { sub.wake = resolve; });
    },
    close() {
      sub.closed = true;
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
  for (const sub of subscribers.get(key) ?? []) {
    if (sub.wake) { const wake = sub.wake; sub.wake = null; wake(message); } else sub.queue.push(message);
  }
}
