// Each record has an independent durable entry. Acknowledge only the exact
// revision that completed, so an in-flight request cannot erase a newer edit.
export type Change<T> = { id: string; before?: T; after?: T; revision: string };
export function queue<T extends { id: string }>(uid: string, kind: 'tasks' | 'events' | 'groups') {
  const prefix = 'hf_pending:' + uid + ':' + kind + ':';
  const key = (id: string) => prefix + encodeURIComponent(id);
  function read(id: string): Change<T> | undefined {
    const raw = localStorage.getItem(key(id));
    return raw ? JSON.parse(raw) : undefined;
  }
  function list(): Change<T>[] {
    return Object.keys(localStorage).filter(k => k.startsWith(prefix))
      .map(k => JSON.parse(localStorage.getItem(k)!) as Change<T>).filter(Boolean);
  }
  function record(before: T[], after: T[], allowDelete = true) {
    const old = new Map(before.map(row => [row.id, row]));
    const next = new Map(after.map(row => [row.id, row]));
    for (const id of new Set([...old.keys(), ...next.keys()])) {
      const a = old.get(id);
      const b = next.get(id);
      if ((!b && !allowDelete) || JSON.stringify(a) === JSON.stringify(b)) continue;
      const prior = read(id);
      const change: Change<T> = { id, before: prior?.before ?? a, after: b, revision: crypto.randomUUID() };
      localStorage.setItem(key(id), JSON.stringify(change));
    }
  }
  function complete(changes: Change<T>[]) {
    for (const change of changes) {
      if (read(change.id)?.revision === change.revision) localStorage.removeItem(key(change.id));
    }
  }
  return { list, record, complete };
}

export function overlay<T extends { id: string }>(rows: T[], pending: Change<T>[]) {
  if (!pending.length) return rows;
  const byId = new Map(rows.map(row => [row.id, row]));
  for (const change of pending) {
    if (change.after) byId.set(change.id, change.after);
    else byId.delete(change.id);
  }
  return [...byId.values()];
}
