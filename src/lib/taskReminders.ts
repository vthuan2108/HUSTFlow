import type { CalendarEvent, CalendarGroup, CultivationManual, TodoItem } from '../types';

export const DAILY_REMINDER_KEY = 'hustflow_daily_reminder';
export const DAILY_NOTIFICATION_ID = 999001;

export interface DailyReminderConfig {
  enabled: boolean;
  time: string; // "HH:mm"
}

export const DEFAULT_DAILY_REMINDER: DailyReminderConfig = {
  enabled: true,
  time: '08:00'
};

export interface ScheduledReminder {
  id: number;
  title: string;
  body: string;
  at: Date;
  todoId?: string;
}

export interface WidgetTaskItem {
  id: string;
  title: string;
  project: string;
  reminderTime: string;
  isCompleted: boolean;
}

export interface WidgetDayPayload {
  date: string;
  dateLabel: string;
  completed: number;
  total: number;
  tasks: WidgetTaskItem[];
}

export interface WidgetPayload {
  updatedAt: number;
  defaultDate: string;
  byDate: Record<string, WidgetDayPayload>;
}

export interface CalendarWidgetEventItem {
  id: string;
  title: string;
  timeRange: string;
  subtitle: string;
  color: string;
  isAllDay: boolean;
}

export interface CalendarWidgetDayPayload {
  date: string;
  monthLabel: string;
  dayNumber: string;
  weekdayLabel: string;
  total: number;
  events: CalendarWidgetEventItem[];
}

export interface CalendarWidgetPayload {
  updatedAt: number;
  defaultDate: string;
  byDate: Record<string, CalendarWidgetDayPayload>;
}

/**
 * Deterministic FNV-1a 32-bit unsigned hash mapped to 1..999000.
 * Never returns 0 and never collides with DAILY_NOTIFICATION_ID (999001).
 */
export function hashNotificationId(todoId: string): number {
  let hash = 2166136261;
  for (let i = 0; i < todoId.length; i++) {
    hash ^= todoId.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return ((hash >>> 0) % 999000) + 1;
}

export function isValidTimeHHmm(time?: string): boolean {
  return typeof time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(time.trim());
}

export function formatYmd(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseLocalDateTime(dateStr: string, timeStr: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr) || !isValidTimeHHmm(timeStr)) return null;
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = timeStr.trim().split(':').map(Number);
  const parsed = new Date(y, m - 1, d, hh, mm, 0, 0);
  if (
    isNaN(parsed.getTime()) ||
    parsed.getFullYear() !== y ||
    parsed.getMonth() !== m - 1 ||
    parsed.getDate() !== d
  ) {
    return null;
  }
  return parsed;
}

export function buildReminderSchedule(
  todos: TodoItem[],
  now: Date = new Date(),
  daily?: DailyReminderConfig
): ScheduledReminder[] {
  const nowMs = now.getTime();
  const maxMs = nowMs + 60 * 86400000;
  const taskReminders: ScheduledReminder[] = [];

  for (const t of todos) {
    if (t.isCompleted || !t.dueDate || !isValidTimeHHmm(t.reminderTime)) continue;
    const at = parseLocalDateTime(t.dueDate, t.reminderTime!);
    if (!at) continue;
    const atMs = at.getTime();
    if (atMs > nowMs && atMs <= maxMs) {
      const project = t.project?.trim();
      taskReminders.push({
        id: hashNotificationId(t.id),
        title: 'HUSTFlow • Nhắc việc',
        body: project ? `[${project}] ${t.title}` : t.title,
        at,
        todoId: t.id
      });
    }
  }

  taskReminders.sort((a, b) => a.at.getTime() - b.at.getTime());
  const result = taskReminders.slice(0, 50);

  if (daily?.enabled && isValidTimeHHmm(daily.time)) {
    const [hh, mm] = daily.time.trim().split(':').map(Number);
    const at = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hh, mm, 0, 0);
    if (at.getTime() <= nowMs) {
      at.setDate(at.getDate() + 1);
    }
    const targetDateStr = formatYmd(at);
    const count = todos.filter(t => !t.isCompleted && t.dueDate === targetDateStr).length;
    result.push({
      id: DAILY_NOTIFICATION_ID,
      title: 'HUSTFlow • Kế hoạch hôm nay',
      body: count > 0
        ? `Bạn có ${count} việc cần hoàn thành hôm nay!`
        : 'Mở HUSTFlow để lên kế hoạch cho ngày mới nhé!',
      at
    });
  }

  return result;
}

function formatVietnameseDayLabel(date: Date): string {
  const day = date.getDay();
  const dayName = day === 0 ? 'CN' : `T${day + 1}`;
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  return `${dayName}, ${dd}/${mm}`;
}

export function buildWidgetPayload(todos: TodoItem[], baseDate: Date = new Date()): WidgetPayload {
  const byDate: Record<string, WidgetDayPayload> = {};
  const defaultDate = formatYmd(baseDate);

  for (let offset = 0; offset < 7; offset++) {
    const dayDate = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate() + offset, 0, 0, 0, 0);
    const ymd = formatYmd(dayDate);
    const dayTodos = todos.filter(t => t.dueDate === ymd);
    const completed = dayTodos.filter(t => t.isCompleted).length;
    const total = dayTodos.length;

    const sorted = [...dayTodos].sort((a, b) => {
      if (a.isCompleted !== b.isCompleted) return a.isCompleted ? 1 : -1;
      const aTime = isValidTimeHHmm(a.reminderTime) ? a.reminderTime!.trim() : '99:99';
      const bTime = isValidTimeHHmm(b.reminderTime) ? b.reminderTime!.trim() : '99:99';
      return aTime < bTime ? -1 : aTime > bTime ? 1 : 0;
    });

    byDate[ymd] = {
      date: ymd,
      dateLabel: formatVietnameseDayLabel(dayDate),
      completed,
      total,
      tasks: sorted.slice(0, 20).map(t => ({
        id: t.id,
        title: t.title,
        project: (t.project || '').trim(),
        reminderTime: isValidTimeHHmm(t.reminderTime) ? t.reminderTime!.trim() : '',
        isCompleted: Boolean(t.isCompleted)
      }))
    };
  }

  return {
    updatedAt: baseDate.getTime(),
    defaultDate,
    byDate
  };
}

function formatVietnameseWeekdayFull(date: Date): string {
  const day = date.getDay();
  return day === 0 ? 'Chủ nhật' : `Thứ ${day + 1}`;
}

function formatHHmm(date: Date): string {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

export function buildCalendarWidgetPayload(
  events: CalendarEvent[],
  groups: CalendarGroup[],
  manuals: CultivationManual[] = [],
  baseDate: Date = new Date()
): CalendarWidgetPayload {
  const byDate: Record<string, CalendarWidgetDayPayload> = {};
  const defaultDate = formatYmd(baseDate);
  const selectedIds = new Set(groups.filter(g => g.isSelected).map(g => g.id));
  const groupColors = new Map(groups.map(g => [g.id, g.backgroundColor || '#2E6930']));
  const activeEvents = groups.length > 0
    ? events.filter(e => !e.calendarId || selectedIds.has(e.calendarId))
    : events;

  const examItems: Array<{ date: string; id: string; title: string; subtitle: string }> = [];
  for (const m of manuals) {
    if (m.midtermExamDate) {
      examItems.push({
        date: m.midtermExamDate,
        id: `exam_midterm_${m.id}`,
        title: `Thi giữa kỳ: ${m.name}`,
        subtitle: 'Lịch thi học phần'
      });
    }
    if (m.finalExamDate) {
      examItems.push({
        date: m.finalExamDate,
        id: `exam_final_${m.id}`,
        title: `Thi cuối kỳ: ${m.name}`,
        subtitle: 'Lịch thi học phần'
      });
    }
    if (m.examDate && !m.midtermExamDate && !m.finalExamDate) {
      examItems.push({
        date: m.examDate,
        id: `exam_${m.id}`,
        title: `Lịch thi: ${m.name}`,
        subtitle: 'Lịch thi học phần'
      });
    }
  }

  for (let offset = 0; offset < 7; offset++) {
    const dayDate = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate() + offset, 0, 0, 0, 0);
    const ymd = formatYmd(dayDate);

    const collected: Array<{ sortKey: number; item: CalendarWidgetEventItem }> = [];

    for (const exam of examItems) {
      if (exam.date !== ymd) continue;
      collected.push({
        sortKey: -2,
        item: {
          id: exam.id,
          title: exam.title,
          timeRange: 'Cả ngày',
          subtitle: exam.subtitle,
          color: '#B85D38',
          isAllDay: true
        }
      });
    }

    for (const ev of activeEvents) {
      const color = groupColors.get(ev.calendarId) || '#2E6930';
      if (ev.start?.date) {
        if (ev.start.date !== ymd) continue;
        collected.push({
          sortKey: -1,
          item: {
            id: ev.id,
            title: ev.summary || 'Sự kiện',
            timeRange: 'Cả ngày',
            subtitle: (ev.description || '').trim(),
            color,
            isAllDay: true
          }
        });
      } else if (ev.start?.dateTime) {
        const startD = new Date(ev.start.dateTime);
        if (isNaN(startD.getTime()) || formatYmd(startD) !== ymd) continue;
        const endD = ev.end?.dateTime ? new Date(ev.end.dateTime) : null;
        const timeRange = endD && !isNaN(endD.getTime())
          ? `${formatHHmm(startD)} – ${formatHHmm(endD)}`
          : formatHHmm(startD);
        collected.push({
          sortKey: startD.getHours() * 60 + startD.getMinutes(),
          item: {
            id: ev.id,
            title: ev.summary || 'Sự kiện',
            timeRange,
            subtitle: (ev.description || '').trim(),
            color,
            isAllDay: false
          }
        });
      }
    }

    collected.sort((a, b) => a.sortKey - b.sortKey);

    byDate[ymd] = {
      date: ymd,
      monthLabel: `THG ${dayDate.getMonth() + 1}`,
      dayNumber: String(dayDate.getDate()),
      weekdayLabel: formatVietnameseWeekdayFull(dayDate),
      total: collected.length,
      events: collected.slice(0, 20).map(entry => entry.item)
    };
  }

  return {
    updatedAt: baseDate.getTime(),
    defaultDate,
    byDate
  };
}
