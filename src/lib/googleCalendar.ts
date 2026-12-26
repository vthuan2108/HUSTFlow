/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { classCalendarPrefix, classCalendarId, classCalendarName, googleClassId, isUniName, mergeClassCalendars } from './timetable';
import { CalendarGroup, CalendarEvent } from '../types';
import { authenticatedGoogleFetch } from './firebase';

async function checkResponse(res: Response, errorLabel: string) {
  if (!res.ok) {
    if (res.status === 401) {
      localStorage.removeItem('tlk_google_access_token');
      throw new Error('GOOGLE_AUTH_401');
    }
    throw new Error(`${errorLabel}: ${res.statusText}`);
  }
}

async function fetchPages(url: string, token: string, errorLabel: string): Promise<any[]> {
  const page = new URL(url);
  const items: any[] = [];
  while (true) {
    const res = await authenticatedGoogleFetch(page.toString(), token);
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
export async function fetchGoogleCalendars(token: string): Promise<any[]> {
  return fetchPages('https://www.googleapis.com/calendar/v3/users/me/calendarList?showHidden=true', token, 'Failed to fetch calendar list');
}

/**
 * Create a new secondary calendar on Google Calendar
 */
export async function createGoogleCalendar(token: string, summary: string): Promise<any> {
  const res = await authenticatedGoogleFetch('https://www.googleapis.com/calendar/v3/calendars', token, {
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
  token: string,
  calendarId: string,
  timeMin: string,
  timeMax: string
): Promise<any[]> {
  const url = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events?timeMin=${encodeURIComponent(timeMin)}&timeMax=${encodeURIComponent(timeMax)}&singleEvents=true`;
  return fetchPages(url, token, 'Failed to fetch calendar events');
}

/**
 * Insert a new event into a Google Calendar
 */
export async function insertGoogleEvent(
  token: string,
  calendarId: string,
  event: Partial<CalendarEvent>
): Promise<any> {
  const classId = event.id?.startsWith(classCalendarPrefix) ? googleClassId(event.id) : undefined;
  const resource = {
    id: classId,
    summary: event.summary,
    description: event.description || '',
    start: event.start,
    end: event.end
  };

  const res = await authenticatedGoogleFetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`, token, {
    method: 'POST',
    body: JSON.stringify(resource)
  });
  if (classId && res.status === 409) {
    const conflict = await res.json();
    if (conflict.error?.errors?.some((item: { reason: string }) => item.reason === 'duplicate')) {
      return { id: classId };
    }
  }
  await checkResponse(res, 'Failed to insert Google Calendar event');
  return await res.json();
}

/**
 * Update an existing event in a Google Calendar
 */
export async function updateGoogleEvent(
  token: string,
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

  const res = await authenticatedGoogleFetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`, token, {
    method: 'PUT',
    body: JSON.stringify(resource)
  });
  await checkResponse(res, 'Failed to update Google Calendar event');
  return await res.json();
}

/**
 * Delete an event from a Google Calendar
 */
export async function deleteGoogleEvent(
  token: string,
  calendarId: string,
  eventId: string
): Promise<void> {
  const res = await authenticatedGoogleFetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`, token, {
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
  token: string,
  localGroups: CalendarGroup[],
  localEvents: CalendarEvent[],
  timeMin: string,
  timeMax: string,
  { uploadClasses = true } = {}
): Promise<{ syncedGroups: CalendarGroup[]; syncedEvents: CalendarEvent[] }> {
  const calendars = await fetchGoogleCalendars(token);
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
      const created = await createGoogleCalendar(token, classCalendarName);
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
    const created = await createGoogleCalendar(token, group.summary);
    group.id = created.id;
    remoteIds.add(group.id);
  }
  const groupIds = new Map(localGroups.map((g, i) => [g.id, syncedGroups[i].id]));
  const events = new Map<string, CalendarEvent>();
  const key = (calendarId: string, id: string) => calendarId + '/' + id;
  const from = Date.parse(timeMin);
  const to = Date.parse(timeMax);

  // Only replace the portion actually returned by a successful fetch. A later
  // semester, a hidden calendar or a failed request must not erase saved classes.
  const refreshed = new Set<string>();
  for (const group of syncedGroups) {
    if (!group.isSelected || !remoteIds.has(group.id)) continue;
    try {
      const remote = await fetchGoogleEvents(token, group.id, timeMin, timeMax);
      for (const event of remote) {
        if (event.status === 'cancelled') continue;
        events.set(key(group.id, event.id), {
          id: event.id, calendarId: group.id, summary: event.summary || 'Không có tiêu đề',
          description: event.description || '',
          start: event.start, end: event.end
        });
      }
      refreshed.add(group.id);
    } catch (error) {
      console.warn('Không tải được lịch ' + group.summary, error);
    }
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
    if (isClass && events.has(key(calendarId, googleClassId(event.id)))) continue;
    if (!remoteIds.has(calendarId) || (isClass && (!uploadClasses || calendarId !== uniId))) {
      events.set(localKey, event);
      continue;
    }
    try {
      const saved = await insertGoogleEvent(token, calendarId, event);
      events.set(key(calendarId, saved.id), { ...event, id: saved.id });
    } catch (error) {
      console.warn('Không gửi được sự kiện lên Google Calendar', error);
      events.set(localKey, event);
    }
  }
  return { syncedGroups, syncedEvents: [...events.values()] };
}
