import test from 'node:test';
import assert from 'node:assert/strict';
import type { TodoItem } from '../src/types';
import {
  DAILY_NOTIFICATION_ID,
  buildCalendarWidgetPayload,
  buildReminderSchedule,
  buildWidgetPayload,
  hashNotificationId,
  isValidTimeHHmm
} from '../src/lib/taskReminders';

const makeTodo = (overrides: Partial<TodoItem>): TodoItem => ({
  id: 't1',
  title: 'Task',
  type: 'DAY',
  isCompleted: false,
  createdAt: '2026-12-26T00:00:00.000Z',
  tuViReward: 15,
  linhThachReward: 5,
  ...overrides
});

test('hashNotificationId is deterministic, positive, and never collides with daily id', () => {
  const samples = ['', 'a', 'todo_1', 'todo_1234567890_abc', 't'.repeat(100)];
  for (const id of samples) {
    const n = hashNotificationId(id);
    assert.ok(Number.isInteger(n));
    assert.ok(n >= 1 && n <= 999000);
    assert.notEqual(n, DAILY_NOTIFICATION_ID);
  }
  assert.equal(hashNotificationId('todo_abc'), hashNotificationId('todo_abc'));
});

test('isValidTimeHHmm validates 24-hour HH:mm strings', () => {
  assert.equal(isValidTimeHHmm('00:00'), true);
  assert.equal(isValidTimeHHmm('23:59'), true);
  assert.equal(isValidTimeHHmm('08:30'), true);
  assert.equal(isValidTimeHHmm('24:00'), false);
  assert.equal(isValidTimeHHmm('8:30'), false);
  assert.equal(isValidTimeHHmm(undefined), false);
});

test('buildReminderSchedule filters past/completed tasks, caps at 50, and schedules daily digest', () => {
  const now = new Date(2026, 11, 27, 9, 0, 0, 0); // Dec 27 2026, 09:00 local

  const todos: TodoItem[] = [
    makeTodo({ id: 'past', title: 'Past', dueDate: '2026-12-27', reminderTime: '08:30' }),
    makeTodo({ id: 'done', title: 'Done', dueDate: '2026-12-27', reminderTime: '14:00', isCompleted: true }),
    makeTodo({ id: 'no-date', title: 'Backlog', reminderTime: '14:00' }),
    makeTodo({ id: 'too-far', title: 'Too far', dueDate: '2027-04-01', reminderTime: '10:00' }),
    makeTodo({ id: 'ok1', title: 'Submit Lab', project: 'HUST', dueDate: '2026-12-27', reminderTime: '15:30' }),
    makeTodo({ id: 'ok2', title: 'Early Tomorrow', dueDate: '2026-12-28', reminderTime: '07:00' })
  ];

  // Since now is 09:00 and daily reminder is 08:00, daily reminder rolls over to Dec 28 08:00
  const schedule = buildReminderSchedule(todos, now, { enabled: true, time: '08:00' });
  assert.equal(schedule.length, 3);
  assert.equal(schedule[0].todoId, 'ok1');
  assert.equal(schedule[0].body, '[HUST] Submit Lab');
  assert.equal(schedule[1].todoId, 'ok2');
  assert.equal(schedule[2].id, DAILY_NOTIFICATION_ID);
  assert.equal(schedule[2].at.getDate(), 28);
  assert.ok(schedule[2].body.includes('1 việc'));

  // Same day daily digest when before reminder time
  const morningNow = new Date(2026, 11, 27, 7, 0, 0, 0);
  const morningSchedule = buildReminderSchedule(todos, morningNow, { enabled: true, time: '08:00' });
  const dailyItem = morningSchedule.find(item => item.id === DAILY_NOTIFICATION_ID)!;
  assert.equal(dailyItem.at.getDate(), 27);
  assert.ok(dailyItem.body.includes('2 việc')); // past (08:30) + ok1 (15:30) incomplete on Dec 27

  // Cap at 50 task reminders + 1 optional daily
  const many: TodoItem[] = Array.from({ length: 65 }, (_, i) =>
    makeTodo({
      id: `many_${i}`,
      title: `Task ${i}`,
      dueDate: '2026-12-28',
      reminderTime: `${String(Math.floor(i / 4)).padStart(2, '0')}:${String((i % 4) * 15).padStart(2, '0')}`
    })
  );
  const capped = buildReminderSchedule(many, now, { enabled: false, time: '08:00' });
  assert.equal(capped.length, 50);
  assert.equal(capped[0].todoId, 'many_0');
});

test('buildWidgetPayload creates 7-day map, sorts incomplete before completed and by reminderTime, caps 20 items', () => {
  const baseDate = new Date(2026, 11, 27, 10, 0, 0, 0); // Sunday 2026-12-27
  const todos: TodoItem[] = [
    makeTodo({ id: 'd1', title: 'Done Early', dueDate: '2026-12-27', reminderTime: '07:00', isCompleted: true }),
    makeTodo({ id: 't_late', title: 'No Time', dueDate: '2026-12-27' }),
    makeTodo({ id: 't_early', title: 'Morning', dueDate: '2026-12-27', reminderTime: '09:30', project: 'IELTS' }),
    makeTodo({ id: 't_mid', title: 'Mid', dueDate: '2026-12-27', reminderTime: '14:00' }),
    makeTodo({ id: 'tomorrow', title: 'Monday Task', dueDate: '2026-12-28' })
  ];

  const payload = buildWidgetPayload(todos, baseDate);
  assert.equal(payload.defaultDate, '2026-12-27');
  assert.equal(Object.keys(payload.byDate).length, 7);

  const sunday = payload.byDate['2026-12-27'];
  assert.equal(sunday.dateLabel, 'CN, 27/12');
  assert.equal(sunday.completed, 1);
  assert.equal(sunday.total, 4);
  assert.deepEqual(sunday.tasks.map(t => t.id), ['t_early', 't_mid', 't_late', 'd1']);
  assert.equal(sunday.tasks[0].project, 'IELTS');

  const monday = payload.byDate['2026-12-28'];
  assert.equal(monday.dateLabel, 'T2, 28/12');
  assert.equal(monday.total, 1);
});

test('buildCalendarWidgetPayload builds 7-day schedule including classes and exams sorted by start time', () => {
  const baseDate = new Date(2026, 11, 27, 8, 0, 0, 0);
  const localIso = (h: number, m: number) => new Date(2026, 11, 27, h, m, 0, 0).toISOString();
  const groups = [
    { id: 'uni', summary: 'Uni calendar', backgroundColor: '#396748', isSelected: true },
    { id: 'hidden', summary: 'Hidden', backgroundColor: '#999999', isSelected: false }
  ];
  const events = [
    {
      id: 'e_pm',
      calendarId: 'uni',
      summary: 'Vật lý đại cương',
      description: 'D9-201',
      start: { dateTime: localIso(14, 0) },
      end: { dateTime: localIso(16, 30) }
    },
    {
      id: 'e_am',
      calendarId: 'uni',
      summary: 'Giải tích 1',
      description: 'TC-304',
      start: { dateTime: localIso(6, 45) },
      end: { dateTime: localIso(9, 10) }
    },
    {
      id: 'e_hidden',
      calendarId: 'hidden',
      summary: 'Should not appear',
      start: { dateTime: localIso(10, 0) },
      end: { dateTime: localIso(11, 0) }
    }
  ];
  const manuals = [
    {
      id: 'm1',
      name: 'Giải tích 1',
      category: 'Academics',
      tier: 'HUYEN' as const,
      stages: [],
      status: 'DANG_TU_LUYEN' as const,
      createdAt: '2026-12-01',
      midtermExamDate: '2026-12-27'
    }
  ];

  const payload = buildCalendarWidgetPayload(events, groups, manuals, baseDate);
  assert.equal(payload.defaultDate, '2026-12-27');
  assert.equal(Object.keys(payload.byDate).length, 7);

  const sunday = payload.byDate['2026-12-27'];
  assert.equal(sunday.monthLabel, 'THG 12');
  assert.equal(sunday.dayNumber, '27');
  assert.equal(sunday.weekdayLabel, 'Chủ nhật');
  assert.equal(sunday.total, 3);
  assert.equal(sunday.events[0].isAllDay, true);
  assert.ok(sunday.events[0].title.includes('Giải tích 1'));
  assert.equal(sunday.events[1].id, 'e_am');
  assert.equal(sunday.events[2].id, 'e_pm');
  assert.equal(sunday.events[1].color, '#396748');
});
