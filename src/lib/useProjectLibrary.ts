import { useEffect, useRef, useState } from 'react';
import { doc, onSnapshot, runTransaction, type DocumentData } from 'firebase/firestore';
import { db } from './firebase';
import {
  changeLibrary, emptyLibrary, importLegacy, libraryView, mergeLibraries, serializeLibrary,
  type LibraryAction, type ProjectLibrary
} from './projectLibrary';

const guestKey = 'tlk_project_library:guest';
const migrationKey = 'tlk_project_library:migrated';
const storageKey = (uid?: string) => uid ? 'tlk_project_library:user:' + uid : guestKey;

function fromCloud(data: DocumentData): ProjectLibrary {
  return data.projectLibrary ?? importLegacy(data.beaverProjects, data.masterTasks);
}

function readLocal(key: string): ProjectLibrary {
  const value = localStorage.getItem(key);
  if (value) return JSON.parse(value);
  if (key !== guestKey || localStorage.getItem(migrationKey)) return emptyLibrary();
  // The original keys stay intact as a backup, never overwritten by a login.
  return importLegacy(
    JSON.parse(localStorage.getItem('tlk_beaver_projects') || '[]'),
    JSON.parse(localStorage.getItem('tlk_beaver_master_tasks') || '[]')
  );
}

function writeLocal(key: string, library: ProjectLibrary) {
  const previous = localStorage.getItem(key);
  const next = serializeLibrary(library);
  if (previous === next) return;
  if (previous) localStorage.setItem(key + ':previous', previous);
  localStorage.setItem(key, next);
}

async function saveProjects(uid: string, library: ProjectLibrary) {
  const ref = doc(db, 'users', uid);
  return runTransaction(db, async tx => {
    const snapshot = await tx.get(ref);
    if (!snapshot.exists()) throw new Error('Profile unavailable');
    const data = snapshot.data();
    const latest = fromCloud(data);
    const merged = mergeLibraries(latest, library);
    if (!data.projectLibrary || serializeLibrary(merged) !== serializeLibrary(latest)) {
      const view = libraryView(merged);
      tx.update(ref, {
        projectLibrary: merged,
        beaverProjects: view.projects.map(p => p.name),
        masterTasks: view.masterTasks
      });
    }
    return merged;
  });
}

export function useProjectLibrary(uid?: string) {
  const [library, setLibrary] = useState(emptyLibrary);
  const [warning, setWarning] = useState('');
  const dispatch = useRef<(action: LibraryAction) => boolean>(() => false);

  useEffect(() => {
    const key = storageKey(uid);
    let current = emptyLibrary();
    let closed = false;
    let saving = false;
    let remote: string | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let unsubscribe: (() => void) | undefined;
    let localFailed = false;

    function apply(incoming: ProjectLibrary) {
      if (closed) return;
      let next = mergeLibraries(current, incoming);
      try {
        next = mergeLibraries(next, readLocal(key));
        writeLocal(key, next);
        if (localFailed) setWarning('');
        localFailed = false;
      } catch (error) {
        localFailed = true;
        console.error('Project storage unavailable', error);
        setWarning('Không lưu được Dự án trên máy. Hãy giữ tab này mở và kiểm tra bộ nhớ trình duyệt.');
      }
      if (serializeLibrary(next) !== serializeLibrary(current)) {
        current = next;
        setLibrary(current);
      }
    }

    async function flush() {
      if (closed || saving || !uid || remote === undefined || remote === serializeLibrary(current)) return;
      saving = true;
      try {
        const merged = await saveProjects(uid, current);
        if (closed) return;
        remote = serializeLibrary(merged);
        apply(merged);
        if (!localFailed) setWarning('');
      } catch (error) {
        if (closed) return;
        console.warn('Project sync pending', error);
        if (!localFailed) setWarning('Dự án đã lưu trên máy. Đang chờ đồng bộ lại.');
        clearTimeout(retry);
        retry = setTimeout(flush, 15000);
        return;
      } finally {
        saving = false;
      }
      // An edit may have happened while the transaction was in flight.
      if (!closed && remote !== serializeLibrary(current)) void flush();
    }

    function onStorage(event: StorageEvent) {
      if (event.key !== key || !event.newValue) return;
      apply(JSON.parse(event.newValue));
      void flush();
    }

    setLibrary(current);
    setWarning('');
    try {
      const guest = readLocal(guestKey);
      apply(guest);
      if (!localFailed) {
        localStorage.setItem(migrationKey, '1');
        if (uid && localStorage.getItem(guestKey)) localStorage.removeItem(guestKey);
      }
    } catch (error) {
      console.error('Project migration failed', error);
      setWarning('Không đọc được Dự án đã lưu. Dữ liệu gốc vẫn được giữ trên máy.');
      return;
    }
    dispatch.current = action => {
      apply(changeLibrary(current, action));
      void flush();
      return !localFailed;
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener('online', flush);

    if (uid) {
      // Wait for the profile to exist. Project edits are independent of the
      // main app's timestamp, Google Tasks, and the three-second autosave.
      unsubscribe = onSnapshot(doc(db, 'users', uid), snapshot => {
        if (closed || !snapshot.exists()) return;
        const data = snapshot.data();
        const incoming = fromCloud(data);
        remote = data.projectLibrary ? serializeLibrary(incoming) : '';
        apply(incoming);
        void flush();
      }, error => {
        console.warn('Project listener unavailable', error);
        if (!closed && !localFailed) setWarning('Dự án đã lưu trên máy. Chưa kết nối được Firebase.');
      });
    }
    return () => {
      closed = true;
      dispatch.current = () => false;
      unsubscribe?.();
      clearTimeout(retry);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('online', flush);
    };
  }, [uid]);

  return { ...libraryView(library), warning, change: (action: LibraryAction) => dispatch.current(action) };
}

export type ProjectController = ReturnType<typeof useProjectLibrary>;
