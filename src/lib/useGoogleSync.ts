import { useEffect, useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { CalendarEvent, CalendarGroup, GradeSubject, TodoItem } from '../types';
import { auth, accessToken, googleSignIn, GoogleAuthError, temporaryGoogleSession } from './firebase';
import { syncGoogleTasks } from './googleTasks';
import { syncGoogleCalendarData } from './googleCalendar';
import { syncGrades } from './googleSheets';
import { overlay, queue } from './syncQueue';

type Service = 'tasks' | 'calendar' | 'grades';
type Setter<T> = Dispatch<SetStateAction<T>>;
type State = {
  uid?: string; ready: boolean;
  tasks: TodoItem[]; setTasks: Setter<TodoItem[]>;
  groups: CalendarGroup[]; setGroups: Setter<CalendarGroup[]>;
  events: CalendarEvent[]; setEvents: Setter<CalendarEvent[]>;
  sheet: string; subjects: GradeSubject[]; dirty: boolean;
  applyGrades: (grades: NonNullable<Awaited<ReturnType<typeof syncGrades>>>) => void;
};
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const services: Service[] = ['tasks', 'calendar', 'grades'];

export function useGoogleSync(state: State) {
  const live = useRef(state);
  const edits = useRef(new Set<Service>());
  const request = useRef<(service?: Service, manual?: boolean, date?: Date) => void>(() => {});
  const [status, setStatus] = useState('Chờ kết nối');
  const [running, setRunning] = useState<Service[]>([]);
  const [reconnect, setReconnect] = useState(false);
  const { uid, ready } = state;

  // Only explicit UI edits are queued. A partial Firestore/extension snapshot must
  // never translate to a series of remote deletes.
  useLayoutEffect(() => {
    const prev = live.current;
    live.current = state;
    const changed = edits.current;
    edits.current = new Set();
    if (!uid || prev.uid !== uid) return;
    try {
      if (changed.has('tasks')) {
        queue<TodoItem>(uid, 'tasks').record(prev.tasks, state.tasks);
        request.current('tasks');
      }
      if (changed.has('calendar')) {
        queue<CalendarGroup>(uid, 'groups').record(prev.groups, state.groups);
        // Removing a calendar from the UI does not delete its remote contents.
        queue<CalendarEvent>(uid, 'events').record(prev.events, state.events, prev.groups.length <= state.groups.length);
        request.current('calendar');
      }
    } catch {
      setStatus('Không lưu được thay đổi. Kiểm tra bộ nhớ trình duyệt.');
    }
  });

  useEffect(() => {
    setRunning([]);
    setReconnect(false);
    if (!uid || !ready) {
      setStatus(navigator.onLine ? 'Chờ tải hồ sơ' : 'Chờ kết nối mạng');
      return;
    }
    const tasks = queue<TodoItem>(uid, 'tasks');
    const groups = queue<CalendarGroup>(uid, 'groups');
    const events = queue<CalendarEvent>(uid, 'events');
    const timers = new Map<Service, ReturnType<typeof setTimeout>>();
    const active = new Set<Service>();
    const waiting = new Set<Service>();
    const errors = new Map<Service, string>();
    let disposed = false;
    let needsLogin = false;
    let paused = false;
    const valid = () => !disposed && auth.currentUser?.uid === uid && localStorage.getItem('hf_google_owner') === uid;
    const show = () => {
      if (!valid()) return;
      setRunning([...active]);
      setReconnect(needsLogin);
      setStatus(!navigator.onLine ? 'Chờ kết nối mạng' : needsLogin ?
        (temporaryGoogleSession() ? 'Kết nối Google · Phiên tạm' : 'Kết nối lại Google') :
        active.size ? 'Đang đồng bộ…' : errors.size ? [...errors.values()].join(' · ') :
        timers.size ? 'Chờ đồng bộ' : temporaryGoogleSession() ? 'Đã đồng bộ · Phiên tạm' : 'Đã đồng bộ');
    };

    async function sync(service: Service, manual: boolean, anchor = new Date()) {
      if (!uid || !valid()) return;
      const initial = live.current;
      if (service === 'grades' && !initial.sheet) return;
      await accessToken(uid);
      if (!valid()) return;
      const s = live.current;
      if (service === 'tasks') {
        const batch = tasks.list();
        const legacy = JSON.parse(localStorage.getItem('tlk_deleted_google_task_ids') || '[]') as string[];
        const result = await syncGoogleTasks(uid, overlay(s.tasks, batch), batch, legacy);
        if (!valid()) return;
        if (live.current.tasks !== s.tasks) { waiting.add(service); return; }
        if (!equal(s.tasks, result)) {
          localStorage.setItem('tlk_todos', JSON.stringify(result));
          s.setTasks(result);
        }
        tasks.complete(batch);
        localStorage.removeItem('tlk_deleted_google_task_ids');
      } else if (service === 'calendar') {
        const selected = groups.list();
        const pending = events.list();
        const localEvents = overlay(s.events, pending);
        const start = new Date(anchor), end = new Date(anchor);
        start.setMonth(start.getMonth() - 6);
        end.setMonth(end.getMonth() + 6);
        const result = await syncGoogleCalendarData(uid, overlay(s.groups, selected), localEvents,
          start.toISOString(), end.toISOString(), { pending });
        if (!valid()) return;
        if (live.current.groups !== s.groups || live.current.events !== s.events) { waiting.add(service); return; }
        if (!equal(s.groups, result.syncedGroups)) {
          localStorage.setItem('tlk_calendar_groups', JSON.stringify(result.syncedGroups));
          s.setGroups(result.syncedGroups);
        }
        if (!equal(s.events, result.syncedEvents)) {
          localStorage.setItem('tlk_calendar_events', JSON.stringify(result.syncedEvents));
          s.setEvents(result.syncedEvents);
        }
        groups.complete(selected);
        events.complete(pending);
        if (result.syncedEvents.some(e => e.id.startsWith('local_'))) throw new Error('Còn sự kiện chưa gửi lên Google.');
      } else {
        const current = () => valid() && s.sheet === live.current.sheet && s.subjects === live.current.subjects;
        const result = await syncGrades(uid, s.sheet, s.subjects, s.dirty, manual, current);
        if (result && current()) s.applyGrades(result);
      }
    }

    async function run(service: Service, manual: boolean, anchor?: Date) {
      timers.delete(service);
      if (!valid() || !navigator.onLine || needsLogin) { show(); return; }
      if (active.has(service)) { waiting.add(service); return; }
      active.add(service);
      show();
      try {
        const work = () => sync(service, manual, anchor);
        if (navigator.locks) await navigator.locks.request('hf:' + uid + ':' + service, work);
        else await work();
        errors.delete(service);
      } catch (error) {
        if (error instanceof GoogleAuthError) needsLogin = true;
        const label = { tasks: 'Tasks', grades: 'Sheets', calendar: 'Calendar' }[service];
        const message = error instanceof Error ? error.message : 'Chưa đồng bộ được';
        errors.set(service, label + ' · ' + message);
        if (manual && valid() && !needsLogin) alert(label + ' · ' + message);
      } finally {
        active.delete(service);
        if (waiting.delete(service) && valid()) schedule(service);
        show();
      }
    }

    function schedule(service?: Service, manual = false, anchor?: Date) {
      if (!valid()) return;
      if (needsLogin && manual) { void googleSignIn().catch(e => alert(e.message)); return; }
      for (const part of service ? [service] : services) {
        if (part === 'grades' && !live.current.sheet) continue;
        if (!manual && !service && timers.has(part)) continue;
        clearTimeout(timers.get(part));
        const delay = manual ? 0 : part === 'grades' && live.current.dirty ? 3000 : 250;
        timers.set(part, setTimeout(() => void run(part, manual, anchor), delay));
      }
      show();
    }

    const wake = () => {
      if (document.hidden) { paused = true; return; }
      if (!needsLogin && (paused || !active.size)) schedule();
      paused = false;
    };
    const connected = () => { needsLogin = false; schedule(); };
    request.current = schedule;
    window.addEventListener('hf:google-connected', connected);
    window.addEventListener('online', wake);
    window.addEventListener('offline', show);
    window.addEventListener('focus', wake);
    document.addEventListener('visibilitychange', wake);
    const poll = setInterval(() => { if (!document.hidden && navigator.onLine && !needsLogin) schedule(); }, 120000);
    schedule();
    return () => {
      disposed = true;
      request.current = () => {};
      clearInterval(poll);
      timers.forEach(t => clearTimeout(t));
      window.removeEventListener('hf:google-connected', connected);
      window.removeEventListener('online', wake);
      window.removeEventListener('offline', show);
      window.removeEventListener('focus', wake);
      document.removeEventListener('visibilitychange', wake);
    };
  }, [uid, ready]);

  useEffect(() => {
    if (state.sheet && (state.dirty || ready)) request.current('grades');
  }, [state.sheet, state.dirty, state.dirty ? state.subjects : null, ready]);

  return {
    status, running, reconnect,
    tasks: (value: SetStateAction<TodoItem[]>) => { edits.current.add('tasks'); state.setTasks(value); },
    events: (value: SetStateAction<CalendarEvent[]>) => { edits.current.add('calendar'); state.setEvents(value); },
    groups: (value: SetStateAction<CalendarGroup[]>) => { edits.current.add('calendar'); state.setGroups(value); },
    manual: (service?: Service, anchor?: Date) => {
      if (!uid || reconnect) void googleSignIn().catch(e => alert(e.message));
      else request.current(service, true, anchor);
    }
  };
}

export type GoogleSync = ReturnType<typeof useGoogleSync>;
