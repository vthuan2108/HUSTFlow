/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { classCalendarPrefix, classCalendarId, classCalendarName, googleClassId, isUniName, mergeClassCalendars } from './timetable';
import { CalendarGroup, CalendarEvent } from '../types';
import type { Change } from './syncQueue';
import { authenticatedGoogleFetch } from './firebase';

async function checkResponse(res: Response, errorLabel: string) {
  if (!res.ok) {
    throw new Error(`${errorLabel}: ${res.statusText}`);
  }
}

async function fetchPages(url: string, uid: string, errorLabel: string): Promise<any[]> {
  const page = new URL(url);
  const items: any[] = [];
  while (true) {
    const res = await authenticatedGoogleFetch(page.toString(), uid);
    await checkResponse(res, errorLabel);
    const data = await res.json();
    items.push(...(data.items ?? []));
    if (!data.nextPageToken) return items;
    page.searchParams.set('pageToken', data.nextPageToken);
  }
}

/**
 * Fetch list of calendars from Google Calendar
 */
export async function fetchGoogleCalendars(uid: string): Promise<any[]> {
  return fetchPages('https://www.googleapis.com/calendar/v3/users/me/calendarList?showHidden=true', uid, 'Failed to fetch calendar list');
}

/**
 * Create a new secondary calendar on Google Calendar
 */
export async function createGoogleCalendar(uid: string, summary: string): Promise<any> {
  const res = await authenticatedGoogleFetch('https://www.googleapis.com/calendar/v3/calendars', uid, {
    method: 'POST',
    body: JSON.stringify({ summary })
  });
  await checkResponse(res, 'Failed to create Google Calendar');
  return await res.json();
}

/**
 * Fetch events for a specific calendar within a time range
 */
export async function fetchGoogleEvents(
  uid: string,
  calendarId: string,
  timeMin: string,
  timeMax: string
): Promise<any[]> {
  const url = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events?timeMin=${encodeURIComponent(timeMin)}&timeMax=${encodeURIComponent(timeMax)}&singleEvents=true`;
  return fetchPages(url, uid, 'Failed to fetch calendar events');
}

function remoteId(id: string) {
  if (id.startsWith(classCalendarPrefix)) return googleClassId(id);
  if (!id.startsWith('local_')) return id;
  return 'huste1' + Array.from(new TextEncoder().encode(id), b => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Insert a new event into a Google Calendar
 */
export async function insertGoogleEvent(
  uid: string,
  calendarId: string,
  event: Partial<CalendarEvent>
): Promise<any> {
  const requestedId = event.id ? remoteId(event.id) : undefined;
  const resource = {
    id: requestedId,
    summary: event.summary,
    description: event.description || '',
    start: event.start,
    end: event.end
  };

  const res = await authenticatedGoogleFetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`, uid, {
    method: 'POST',
    body: JSON.stringify(resource)
  });
  if (requestedId && res.status === 409) {
    const conflict = await res.json();
    if (conflict.error?.errors?.some((item: { reason: string }) => item.reason === 'duplicate')) {
      return { id: requestedId };
    }
  }
  await checkResponse(res, 'Failed to insert Google Calendar event');
  return await res.json();
}

/**
 * Update an existing event in a Google Calendar
 */
export async function updateGoogleEvent(
  uid: string,
  calendarId: string,
  eventId: string,
  event: Partial<CalendarEvent>
): Promise<any> {
  const resource = {
    summary: event.summary,
    description: event.description || '',
    start: event.start,
    end: event.end
  };

  const res = await authenticatedGoogleFetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`, uid, {
    method: 'PATCH',
    body: JSON.stringify(resource)
  });
  await checkResponse(res, 'Failed to update Google Calendar event');
  return await res.json();
}

/**
 * Delete an event from a Google Calendar
 */
export async function deleteGoogleEvent(
  uid: string,
  calendarId: string,
  eventId: string
): Promise<void> {
  const res = await authenticatedGoogleFetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`, uid, {
    method: 'DELETE'
  });
  if (!res.ok && res.status !== 410 && res.status !== 404) {
    await checkResponse(res, 'Failed to delete Google Calendar event');
  }
}

const isLocalGroupId = (id: string): boolean => {
  return id.startsWith('group_') || id.startsWith('local_') || (!id.includes('@') && id !== 'primary');
};

/**
 * Full bidirectional synchronization of Google Calendar groups (calendars) and events
 */
export async function syncGoogleCalendarData(
  uid: string,
  localGroups: CalendarGroup[],
  localEvents: CalendarEvent[],
  timeMin: string,
  timeMax: string,
  { uploadClasses = true, pending = [] as Change<CalendarEvent>[] } = {}
): Promise<{ syncedGroups: CalendarGroup[]; syncedEvents: CalendarEvent[] }> {
  const calendars = await fetchGoogleCalendars(uid);
  const remoteIds = new Set<string>(calendars.map(c => c.id));
  const hasClasses = localGroups.some(g => g.id.startsWith(classCalendarPrefix)) ||
    localEvents.some(e => e.id.startsWith(classCalendarPrefix));
  let uniId: string | undefined;
  if (hasClasses) {
    const matches = calendars.filter(c => isUniName(c.summaryOverride || c.summary || ''));
    const writable = matches.filter(c => ['owner', 'writer', 'writerWithoutPrivateAccess'].includes(c.accessRole));
    const linked = writable.find(c => localGroups.some(g => g.id === c.id && isUniName(g.summary)));
    const destination = linked ?? writable.find(c => c.accessRole === 'owner') ?? writable[0];
    uniId = destination?.id;
    if (uploadClasses && !uniId) {
      if (matches.length) throw new Error('Bạn chưa có quyền ghi vào Uni calendar. Hãy kiểm tra quyền trên Google Calendar.');
      const created = await createGoogleCalendar(uid, classCalendarName);
      uniId = created.id;
      if (!uniId) throw new Error('Không tạo được Uni calendar.');
      remoteIds.add(uniId);
    }
    const merged = mergeClassCalendars(localGroups, localEvents, uniId ?? classCalendarId);
    localGroups = merged.groups;
    localEvents = merged.events;
  }

  // Clone groups before linking so their old IDs remain available for event mapping.
  const syncedGroups = localGroups.map(g => ({ ...g }));
  for (const cal of calendars) {
    if (cal.hidden || syncedGroups.some(g => g.id === cal.id)) continue;
    const name = cal.summaryOverride || cal.summary;
    const placeholder = syncedGroups.find(g => !remoteIds.has(g.id) && g.id !== classCalendarId &&
      (cal.primary ? g.isPrimary || g.id === 'group_tasks' :
        isLocalGroupId(g.id) && g.summary.toLowerCase() === name.toLowerCase()));
    if (placeholder) {
      placeholder.id = cal.id;
      placeholder.isPrimary = !!cal.primary;
    } else {
      syncedGroups.push({
        id: cal.id, summary: name, backgroundColor: cal.backgroundColor || '#8b5cf6',
        isSelected: true, isPrimary: !!cal.primary
      });
    }
  }

  for (const group of syncedGroups) {
    if (group.id === classCalendarId || remoteIds.has(group.id) || !isLocalGroupId(group.id)) continue;
    const created = await createGoogleCalendar(uid, group.summary);
    group.id = created.id;
    remoteIds.add(group.id);
  }
  const groupIds = new Map(localGroups.map((g, i) => [g.id, syncedGroups[i].id]));
  const primary = calendars.find(c => c.primary);
  if (primary && !groupIds.has('group_tasks')) groupIds.set('group_tasks', primary.id);
  const events = new Map<string, CalendarEvent>();
  const changed = new Set<string>();
  for (const edit of pending) {
    const before = edit.before;
    if (!before || before.id.startsWith('exam_')) continue;
    const source = groupIds.get(before.calendarId) ?? before.calendarId;
    if (!remoteIds.has(source)) {
      if (before.id.startsWith('local_')) continue;
      throw new Error('Không tìm thấy lịch nguồn. Đã giữ thay đổi trên máy.');
    }
    const id = remoteId(before.id);
    if (!edit.after) {
      await deleteGoogleEvent(uid, source, id);
    } else if (!before.id.startsWith('local_')) {
      const destination = groupIds.get(edit.after.calendarId) ?? edit.after.calendarId;
      if (destination !== source) {
        if (!remoteIds.has(destination)) throw new Error('Chưa kết nối lịch đích.');
        const move = await authenticatedGoogleFetch('https://www.googleapis.com/calendar/v3/calendars/' +
          encodeURIComponent(source) + '/events/' + encodeURIComponent(id) + '/move?destination=' +
          encodeURIComponent(destination), uid, { method: 'POST' });
        if (move.status !== 404 && move.status !== 410) await checkResponse(move, 'Không chuyển được sự kiện');
      }
      await updateGoogleEvent(uid, destination, id, edit.after);
    } else changed.add(id);
  }
  const key = (calendarId: string, id: string) => calendarId + '/' + id;
  const from = Date.parse(timeMin);
  const to = Date.parse(timeMax);

  // Only replace the portion actually returned by a successful fetch. A later
  // semester, a hidden calendar or a failed request must not erase saved classes.
  const refreshed = new Set<string>();
  for (const group of syncedGroups) {
    if (!group.isSelected || !remoteIds.has(group.id)) continue;
    const remote = await fetchGoogleEvents(uid, group.id, timeMin, timeMax);
    for (const event of remote) {
      if (event.status === 'cancelled') continue;
      events.set(key(group.id, event.id), {
        id: event.id, calendarId: group.id, summary: event.summary || 'Không có tiêu đề',
        description: event.description || '',
        start: event.start, end: event.end
      });
    }
    refreshed.add(group.id);
  }

  for (const original of localEvents) {
    const calendarId = groupIds.get(original.calendarId) ?? original.calendarId;
    const event = { ...original, calendarId };
    const localKey = key(calendarId, event.id);
    if (!event.id.startsWith('local_')) {
      const start = Date.parse(event.start.dateTime || event.start.date || '');
      if (!events.has(localKey) && (event.id.startsWith('exam_') || !refreshed.has(calendarId) ||
        !Number.isFinite(start) || start < from || start >= to)) events.set(localKey, event);
      continue;
    }

    const isClass = event.id.startsWith(classCalendarPrefix);
    const id = remoteId(event.id);
    if (events.has(key(calendarId, id))) {
      if (changed.has(id)) {
        await updateGoogleEvent(uid, calendarId, id, event);
        events.set(key(calendarId, id), { ...event, id });
      }
      continue;
    }
    if (!remoteIds.has(calendarId) || (isClass && (!uploadClasses || calendarId !== uniId))) {
      events.set(localKey, event);
      continue;
    }
    const saved = await insertGoogleEvent(uid, calendarId, event);
    if (changed.has(id) && !saved.start) await updateGoogleEvent(uid, calendarId, id, event);
    events.set(key(calendarId, saved.id), { ...event, id: saved.id });
  }
  return { syncedGroups, syncedEvents: [...events.values()] };
}
