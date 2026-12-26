// A project task has no date. Scheduling creates a separate TodoItem.
type RecordBase = { id: string; changed: number; deleted?: boolean };
type Project = RecordBase & { name: string };
type Task = RecordBase & { title: string; projectId: string };
export type ProjectLibrary = { projects: Project[]; tasks: Task[] };
export type MasterTask = { id: string; title: string; project: string };
export type LibraryAction =
  | { type: 'addProject'; name: string }
  | { type: 'renameProject'; id: string; name: string }
  | { type: 'deleteProject'; id: string }
  | { type: 'addTask'; projectId: string; title: string }
  | { type: 'renameTask'; id: string; title: string }
  | { type: 'deleteTask'; id: string };

export const emptyLibrary = (): ProjectLibrary => ({ projects: [], tasks: [] });
const normalize = (value: string) => value.trim().toLowerCase();

// The same legacy entry on two devices must get the same ID.
export function importLegacy(names: string[] = [], tasks: { title: string; project: string }[] = []) {
  const projects = new Map<string, Project>();
  const items = new Map<string, Task>();
  function ensureProject(name: string) {
    const id = 'p:' + normalize(name);
    if (!projects.has(id)) projects.set(id, { id, name: name.trim(), changed: 0 });
    return id;
  }
  for (const name of names) if (name?.trim()) ensureProject(name);
  for (const task of tasks) {
    if (!task?.project?.trim() || !task.title?.trim()) continue;
    const projectId = ensureProject(task.project);
    const id = 't:' + JSON.stringify([projectId, normalize(task.title)]);
    items.set(id, { id, title: task.title.trim(), projectId, changed: 0 });
  }
  return { projects: [...projects.values()], tasks: [...items.values()] };
}

// Resolve only edits to the same record. A missing row is never a deletion.
// Tombstones prevent an old tab or an offline device from resurrecting deletions.
export const serializeLibrary = (data: ProjectLibrary | RecordBase) =>
  JSON.stringify(data, ['projects', 'tasks', 'id', 'name', 'projectId', 'title', 'changed', 'deleted']);

function combine<T extends RecordBase>(left: T[], right: T[]): T[] {
  const rows = new Map(left.map(row => [row.id, row]));
  for (const row of right) {
    const prev = rows.get(row.id);
    if (!prev || row.changed > prev.changed || (row.changed === prev.changed &&
        (Boolean(row.deleted) !== Boolean(prev.deleted) ? row.deleted : serializeLibrary(row) > serializeLibrary(prev)))) {
      rows.set(row.id, row);
    }
  }
  return [...rows.values()].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

export function mergeLibraries(a: ProjectLibrary, b: ProjectLibrary): ProjectLibrary {
  return { projects: combine(a.projects, b.projects), tasks: combine(a.tasks, b.tasks) };
}

export function libraryView(data: ProjectLibrary) {
  const active = data.tasks.filter(t => !t.deleted);
  const used = new Set(active.map(t => t.projectId));
  // Keep a concurrent addition visible even if another device removed its parent.
  const projects = data.projects.filter(p => !p.deleted || used.has(p.id));
  const names = new Map(projects.map(p => [p.id, p.name]));
  const masterTasks = active.map(t => ({ id: t.id, title: t.title, project: names.get(t.projectId)! }));
  return { projects, masterTasks };
}

export function changeLibrary(data: ProjectLibrary, action: LibraryAction): ProjectLibrary {
  const { projects, tasks } = data;
  const nextTime = (row: RecordBase) => Math.max(Date.now(), row.changed + 1);
  const remove = <T extends RecordBase>(row: T) => ({ ...row, changed: nextTime(row), deleted: true });
  switch (action.type) {
    case 'addProject': {
      if (projects.some(p => !p.deleted && normalize(p.name) === normalize(action.name))) return data;
      let id = 'p:' + normalize(action.name);
      if (projects.some(p => p.id === id)) id = 'p:' + crypto.randomUUID();
      return { projects: [...projects, { id, name: action.name, changed: Date.now() }], tasks };
    }
    case 'renameProject':
      return { tasks, projects: projects.map(p => p.id === action.id
        ? { ...p, name: action.name, changed: nextTime(p), deleted: false } : p) };
    case 'deleteProject':
      return {
        projects: projects.map(p => p.id === action.id ? remove(p) : p),
        tasks: tasks.map(t => t.projectId === action.id ? remove(t) : t)
      };
    case 'addTask': {
      if (tasks.some(t => !t.deleted && t.projectId === action.projectId && normalize(t.title) === normalize(action.title))) return data;
      const task = { id: 'u:' + Date.now() + ':' + crypto.randomUUID(), title: action.title, projectId: action.projectId, changed: Date.now() };
      return { projects, tasks: [...tasks, task] };
    }
    case 'renameTask':
      return { projects, tasks: tasks.map(t => t.id === action.id && !t.deleted
        ? { ...t, title: action.title, changed: nextTime(t) } : t) };
    case 'deleteTask':
      return { projects, tasks: tasks.map(t => t.id === action.id ? remove(t) : t) };
  }
}
