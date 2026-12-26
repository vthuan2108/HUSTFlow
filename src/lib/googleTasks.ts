import type { TodoItem } from '../types';
import { authenticatedGoogleFetch } from './firebase';
import type { Change } from './syncQueue';

const root = 'https://tasks.googleapis.com/tasks/v1';
type Remote = { id: string; title?: string; notes?: string; status?: string; updated?: string; completed?: string;
  due?: string; deleted?: boolean; parent?: string; listId: string; listName: string };

async function call(uid: string, path: string, method = 'GET', body?: object) {
  const res = await authenticatedGoogleFetch(root + path, uid, { method, body: body && JSON.stringify(body) });
  if (method === 'DELETE' && [404, 410].includes(res.status)) return;
  if (!res.ok) throw new Error('Google Tasks · ' + res.status);
  return res.status === 204 ? undefined : res.json();
}

async function pages(uid: string, path: string, params: Record<string, string> = {}) {
  const items = [];
  let pageToken = '';
  do {
    const query = new URLSearchParams({ maxResults: '100', ...params, ...(pageToken ? { pageToken } : {}) });
    const page = await call(uid, path + '?' + query);
    items.push(...(page.items ?? []));
    pageToken = page.nextPageToken;
  } while (pageToken);
  return items;
}

function patch(todo: TodoItem, before?: TodoItem) {
  const body: Record<string, unknown> = {};
  if (before?.title !== todo.title) body.title = todo.title;
  if (before?.dueDate !== todo.dueDate) body.due = todo.dueDate ? todo.dueDate + 'T12:00:00.000Z' : null;
  if (before?.isCompleted !== todo.isCompleted) {
    body.status = todo.isCompleted ? 'completed' : 'needsAction';
    if (todo.isCompleted || before) body.completed = todo.isCompleted ? todo.completedAt || new Date().toISOString() : null;
  }
  if (before?.link !== todo.link) body.notes = todo.link || null;
  return body;
}

function fromGoogle(row: Remote, existing?: TodoItem): TodoItem {
  const isCompleted = row.status === 'completed';
  const title = row.title?.trim() || row.notes?.split('\n')[0] || 'Nhiệm vụ không tên';
  const generic = ['tasks','my tasks','default','chung','hustflow'].includes(row.listName.toLowerCase());
  return {
    ...(existing ?? {
      id: 'todo_pulled_' + row.id, createdAt: row.updated || new Date().toISOString(),
      type: 'DAY', tuViReward: 15, linhThachReward: 5, difficulty: 'SO_CAP',
      project: generic ? '' : row.listName
    }),
    title, isCompleted, completedAt: isCompleted ? row.completed || row.updated : undefined,
    dueDate: row.due?.split('T')[0], googleTaskId: row.id, googleTaskListId: row.listId,
    googleTaskListName: row.listName, link: /^https?:\/\//i.test(row.notes || '') ? row.notes?.trim() : undefined
  };
}

export async function syncGoogleTasks(uid: string, todos: TodoItem[], pending: Change<TodoItem>[], legacyDeleted: string[]) {
  // Complete every list before making writes. A failed page is never evidence of deletion.
  const lists = await pages(uid, '/users/@me/lists');
  const primary = await call(uid, '/users/@me/lists/@default');
  if (!primary?.id) throw new Error('Không đọc được danh sách Google Tasks mặc định.');
  if (!lists.some(l => l.id === primary.id)) lists.push(primary);
  const remote = new Map<string, Remote>();
  const path = (id: string) => '/lists/' + encodeURIComponent(id) + '/tasks';
  for (const list of lists) {
    const tasks = await pages(uid, path(list.id), { showCompleted: 'true', showHidden: 'true', showDeleted: 'true' });
    for (const row of tasks) remote.set(row.id, { ...row, listId: list.id, listName: list.title || 'My Tasks' });
  }
  const byId = new Map(pending.map(c => [c.id, c]));
  const linked = new Set(todos.map(t => t.googleTaskId).filter(Boolean));
  const receipt = (id: string) => 'hf_created:' + uid + ':' + id;
  const deleted = new Set(legacyDeleted);
  for (const c of pending) {
    if (c.after) continue;
    const id = c.before?.googleTaskId || localStorage.getItem(receipt(c.id));
    if (id && !linked.has(id)) deleted.add(id);
  }
  for (const id of deleted) {
    const row = remote.get(id);
    if (row && !row.deleted) await call(uid, path(row.listId) + '/' + encodeURIComponent(id), 'DELETE');
    remote.delete(id);
  }

  const result: TodoItem[] = [];
  const used = new Set<string>();
  for (const todo of todos) {
    const change = byId.get(todo.id);
    const known = todo.googleTaskId || localStorage.getItem(receipt(todo.id));
    if (known && (used.has(known) || deleted.has(known))) continue;
    let row = known ? remote.get(known) : undefined;
    if (known && (!row || row.deleted)) {
      if (change) throw new Error('Task vừa sửa đã bị xóa hoặc mất quyền trên Google. Bản sửa vẫn được giữ trên máy.');
      if (!row) result.push(todo);
      continue;
    }
    if (!row) {
      // Recover a lost POST response without conflating tasks on different dates or lists.
      const matches = [...remote.values()].filter(r => !r.deleted && !r.parent && !linked.has(r.id) &&
        !used.has(r.id) && r.listId === primary.id && r.title?.trim() === todo.title.trim() &&
        r.due?.split('T')[0] === todo.dueDate && (r.notes || '') === (todo.link || ''));
      if (matches.length === 1) row = matches[0];
      else {
        const saved = await call(uid, path(primary.id), 'POST', patch(todo));
        localStorage.setItem(receipt(todo.id), saved.id);
        row = { ...saved, listId: primary.id, listName: primary.title || 'My Tasks' } as Remote;
      }
    } else if (change) {
      const edits = patch(todo, change.before);
      if (Object.keys(edits).length) {
        const saved = await call(uid, path(row.listId) + '/' + encodeURIComponent(row.id), 'PATCH', edits);
        row = { ...row, ...saved };
      }
    }
    if (!row?.id) throw new Error('Google Tasks chưa xác nhận thay đổi.');
    used.add(row.id);
    result.push(fromGoogle(row, todo));
  }
  for (const row of remote.values()) {
    if (!row.deleted && !used.has(row.id)) result.push(fromGoogle(row));
  }
  return result;
}
