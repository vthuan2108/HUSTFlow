import type { CalendarEvent, CalendarGroup } from '../types';

export const classCalendarPrefix = 'local_hust_classes_';
export const classCalendarId = classCalendarPrefix + 'uni';
export const classCalendarName = 'Uni calendar';
export const isUniName = (name: string) => name.trim().toLowerCase() === classCalendarName.toLowerCase();
const googleClassPrefix = 'hustc1';
export const isClassEvent = (id: string) => id.startsWith(classCalendarPrefix) || id.startsWith(googleClassPrefix);

// Google's caller-supplied IDs accept base32hex characters. A stable ID makes
// a retry safe even if Google saved the event before the connection dropped.
export function googleClassId(localId: string) {
  const bytes = new TextEncoder().encode(localId.slice(classCalendarPrefix.length));
  return googleClassPrefix + Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

// Keep legacy class event IDs, including the term, when merging semester calendars.
export function mergeClassCalendars(groups: CalendarGroup[], events: CalendarEvent[], linkedId?: string) {
  const placeholders = groups.filter(g => g.id.startsWith(classCalendarPrefix) ||
    (g.id.startsWith('group_') || g.id.startsWith('local_')) && isUniName(g.summary));
  const previous = groups.find(g => g.id === linkedId) ?? groups.find(g => isUniName(g.summary) && !placeholders.includes(g));
  const id = linkedId ?? previous?.id ?? classCalendarId;
  const target: CalendarGroup = {
    ...(previous ?? placeholders[0] ?? { backgroundColor: '#396748', isSelected: true }),
    id, summary: classCalendarName
  };
  const oldIds = new Set(placeholders.map(g => g.id));
  return {
    calendarId: id,
    groups: [...groups.filter(g => !oldIds.has(g.id) && g.id !== id), target],
    events: events.map(e => oldIds.has(e.calendarId) || e.calendarId.startsWith(classCalendarPrefix) ||
      e.id.startsWith(classCalendarPrefix) ? { ...e, calendarId: id } : e)
  };
}

// Only keep scheduling fields. The notes column can contain private contact details.
export type Meeting = {
  subject: string;
  name: string;
  type: string;
  room: string;
  day: number;
  time: string;
  weeks: string;
  cancelled: boolean;
  paired: string;
};
export type Catalog = { term: string; classes: Record<string, Meeting[]> };

const clean = (value: unknown) => {
  const text = String(value ?? '').trim();
  return text.toUpperCase() === 'NULL' ? '' : text;
};

export function parseTimetable(rows: unknown[][]): Catalog {
  const normalize = (value: unknown) => clean(value).normalize('NFC').toLowerCase().replace(/[ _]+/g, '');
  const header = rows.findIndex(row => row.some(cell => normalize(cell) === 'mãlớp'));
  const fields = rows[header]?.map(normalize) ?? [];
  const required = ['kỳ', 'mãlớp', 'mãhp', 'tênhp', 'thứ', 'thờigian', 'tuần', 'phòng'];
  if (required.some(key => !fields.includes(key))) throw new Error('Không tìm thấy các cột thời khóa biểu HUST trong trang đầu tiên.');
  const catalog: Catalog = { term: '', classes: Object.create(null) };
  for (const row of rows.slice(header + 1)) {
    const field = (key: string) => clean(row[fields.indexOf(key)]);
    const code = field('mãlớp').toUpperCase();
    const term = field('kỳ');
    if (!code || !term || !field('tênhp')) continue;
    if (catalog.term && term !== catalog.term) throw new Error('Vui lòng chọn file của một học kỳ.');
    catalog.term = term;
    const paired = field('mãlớpkèm');
    (catalog.classes[code] ??= []).push({
      name: field('tênhp'), subject: field('mãhp'), type: field('loạilớp'),
      room: field('phòng'), day: Number(field('thứ')), time: field('thờigian'),
      weeks: field('tuần'), cancelled: /huỷ|hủy/i.test(field('trạngthái')),
      paired: paired === code ? '' : paired
    });
  }
  if (!catalog.term) throw new Error('Không có dữ liệu lớp học trong file.');
  return catalog;
}

export function expandWeeks(input: string): number[] {
  const weeks = new Set<number>();
  for (const part of input.split(/[,;]/)) {
    if (!part.trim()) continue;
    const match = /^(\d{1,2})(?:\s*[-–]\s*(\d{1,2}))?$/.exec(part.trim());
    if (!match) return [];
    const start = Number(match[1]);
    const end = Number(match[2] ?? start);
    if (!start || end > 54 || start > end) return [];
    for (let w = start; w <= end; w++) weeks.add(w);
  }
  return [...weeks].sort((a, b) => a - b);
}

export function getHours(input: string) {
  const match = /^([01]\d|2[0-3]):?([0-5]\d)\s*[-–]\s*([01]\d|2[0-3]):?([0-5]\d)$/.exec(input);
  if (!match) return null;
  const from = match[1] + ':' + match[2];
  const to = match[3] + ':' + match[4];
  return from < to ? { from, to } : null;
}

export function validMonday(date: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && new Date(date + 'T00:00:00Z').getUTCDay() === 1;
}

export function classEvents(catalog: Catalog, code: string, monday: string) {
  const result = new Map<string, CalendarEvent>();
  const calendarId = classCalendarId;
  const meetings = Object.hasOwn(catalog.classes, code) ? catalog.classes[code] : [];
  const warnings = new Set<string>();
  if (!meetings.length) warnings.add('Không tìm thấy mã lớp');
  for (const meeting of meetings) {
    const { name, subject, type, day, room, cancelled } = meeting;
    if (cancelled) { warnings.add('Lớp đã hủy'); continue; }
    const hours = getHours(meeting.time);
    const weeks = new Set<number>();
    for (const part of meeting.weeks.split(/[,;]/).map(s => s.trim()).filter(Boolean)) {
      const parsed = expandWeeks(part);
      if (!parsed.length) warnings.add('Bỏ qua khoảng tuần không hợp lệ ' + part);
      parsed.forEach(week => weeks.add(week));
    }
    if (!hours || !weeks.size || !Number.isInteger(day) || day < 2 || day > 8) {
      warnings.add('Chưa có lịch học hợp lệ');
      continue;
    }
    if (!validMonday(monday)) continue;
    for (const week of weeks) {
      // Count from HUST's academic week 1, independently of ISO weeks and DST.
      const date = new Date(monday + 'T00:00:00Z');
      date.setUTCDate(date.getUTCDate() + 7 * (week - 1) + day - 2);
      const ymd = date.toISOString().slice(0, 10);
      const id = classCalendarPrefix + catalog.term + '_' + code + '_' + ymd + '_' + hours.from;
      result.set(id, {
        id, calendarId,
        summary: name + ' · ' + code,
        description: [subject, type, room, 'Tuần ' + week, 'Kỳ ' + catalog.term].filter(Boolean).join(' · '),
        start: { dateTime: ymd + 'T' + hours.from + ':00+07:00' },
        end: { dateTime: ymd + 'T' + hours.to + ':00+07:00' }
      });
    }
  }
  return { code, meetings, events: [...result.values()], warnings: [...warnings] };
}
