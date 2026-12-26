import assert from 'node:assert/strict';
import test from 'node:test';
import { changeLibrary, importLegacy, libraryView, mergeLibraries } from '../src/lib/projectLibrary';

const base = importLegacy([], [{ project: 'Piano', title: 'Do homework' }]);
const projectId = base.projects[0].id;
const taskId = base.tasks[0].id;

test('legacy project tasks keep their titles and need no scheduled date', () => {
  const copy = importLegacy(['Piano'], [{ project: 'Piano', title: 'Do homework' }]);
  const view = libraryView(mergeLibraries(base, copy));
  assert.deepEqual(view.projects.map(p => p.name), ['Piano']);
  assert.deepEqual(view.masterTasks, [{ id: taskId, project: 'Piano', title: 'Do homework' }]);
});

test('two tabs adding different tasks survive a stale cloud snapshot', () => {
  const left = changeLibrary(base, { type: 'addTask', projectId, title: 'B' });
  const right = changeLibrary(base, { type: 'addTask', projectId, title: 'C' });
  const both = mergeLibraries(left, right);
  assert.deepEqual(both, mergeLibraries(right, left));
  assert.deepEqual(mergeLibraries(both, base), both);
  assert.deepEqual(libraryView(both).masterTasks.map(t => t.title).sort(), ['B', 'C', 'Do homework']);
});

test('old snapshots cannot undo renames or restore a deleted task', () => {
  const renamed = changeLibrary(base, { type: 'renameProject', id: projectId, name: 'Music' });
  const updated = changeLibrary(renamed, { type: 'renameTask', id: taskId, title: 'Practice' });
  assert.deepEqual(libraryView(mergeLibraries(base, updated)).masterTasks,
    [{ id: taskId, title: 'Practice', project: 'Music' }]);
  const removed = changeLibrary(updated, { type: 'deleteTask', id: taskId });
  assert.deepEqual(libraryView(mergeLibraries(removed, updated)).masterTasks, []);
});

test('a concurrent addition stays visible when the other tab deletes the project', () => {
  const removed = changeLibrary(base, { type: 'deleteProject', id: projectId });
  const added = changeLibrary(base, { type: 'addTask', projectId, title: 'New' });
  const view = libraryView(mergeLibraries(removed, added));
  assert.equal(view.projects[0].name, 'Piano');
  assert.deepEqual(view.masterTasks.map(t => t.title), ['New']);
});
