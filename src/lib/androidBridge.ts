import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { LocalNotifications } from '@capacitor/local-notifications';
import { StatusBar, Style } from '@capacitor/status-bar';
import type { CalendarEvent, CalendarGroup, CultivationManual, TodoItem } from '../types';
import {
  DAILY_REMINDER_KEY,
  DEFAULT_DAILY_REMINDER,
  buildCalendarWidgetPayload,
  buildReminderSchedule,
  buildWidgetPayload,
  isValidTimeHHmm,
  type DailyReminderConfig
} from './taskReminders';

interface HustFlowWidgetPlugin {
  updateTasks(options: { payload: string }): Promise<void>;
  updateCalendar(options: { payload: string }): Promise<void>;
  consumePendingToggles(): Promise<{ toggles: Record<string, boolean> }>;
  consumePendingTab(): Promise<{ tab?: string }>;
}

const HustFlowWidget = registerPlugin<HustFlowWidgetPlugin>('HustFlowWidget');

const CHANNEL_ID = 'hustflow_tasks';

export function isNativeAndroid(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export function loadDailyReminderConfig(): DailyReminderConfig {
  try {
    const raw = localStorage.getItem(DAILY_REMINDER_KEY);
    if (!raw) return DEFAULT_DAILY_REMINDER;
    const parsed = JSON.parse(raw);
    return {
      enabled: typeof parsed?.enabled === 'boolean' ? parsed.enabled : DEFAULT_DAILY_REMINDER.enabled,
      time: isValidTimeHHmm(parsed?.time) ? parsed.time.trim() : DEFAULT_DAILY_REMINDER.time
    };
  } catch {
    return DEFAULT_DAILY_REMINDER;
  }
}

export function saveDailyReminderConfig(config: DailyReminderConfig): void {
  const safe: DailyReminderConfig = {
    enabled: Boolean(config.enabled),
    time: isValidTimeHHmm(config.time) ? config.time.trim() : DEFAULT_DAILY_REMINDER.time
  };
  localStorage.setItem(DAILY_REMINDER_KEY, JSON.stringify(safe));
}

async function ensureChannel(): Promise<void> {
  if (!isNativeAndroid()) return;
  try {
    await LocalNotifications.createChannel({
      id: CHANNEL_ID,
      name: 'Nhắc việc HUSTFlow',
      description: 'Thông báo nhắc nhở công việc theo giờ',
      importance: 4,
      vibration: true,
      visibility: 1
    });
  } catch {
    // Channel creation can be ignored on older OS / non-Android runtimes
  }
}

export async function getNotificationPermissionState(): Promise<'granted' | 'denied' | 'prompt' | 'web'> {
  if (!isNativeAndroid()) return 'web';
  try {
    const status = await LocalNotifications.checkPermissions();
    if (status.display === 'granted') return 'granted';
    if (status.display === 'denied') return 'denied';
    return 'prompt';
  } catch {
    return 'prompt';
  }
}

export async function ensureNotificationPermission(): Promise<boolean> {
  if (!isNativeAndroid()) return false;
  await ensureChannel();
  try {
    const current = await LocalNotifications.checkPermissions();
    if (current.display === 'granted') return true;
    const requested = await LocalNotifications.requestPermissions();
    return requested.display === 'granted';
  } catch {
    return false;
  }
}

export async function syncTaskNotifications(todos: TodoItem[]): Promise<void> {
  if (!isNativeAndroid()) return;
  try {
    const perms = await LocalNotifications.checkPermissions();
    if (perms.display !== 'granted') return;

    await ensureChannel();
    const pending = await LocalNotifications.getPending();
    if (pending.notifications.length > 0) {
      await LocalNotifications.cancel({
        notifications: pending.notifications.map(n => ({ id: n.id }))
      });
    }

    const items = buildReminderSchedule(todos, new Date(), loadDailyReminderConfig());
    if (items.length === 0) return;

    await LocalNotifications.schedule({
      notifications: items.map(item => ({
        id: item.id,
        title: item.title,
        body: item.body,
        channelId: CHANNEL_ID,
        smallIcon: 'ic_stat_hustflow',
        iconColor: '#2E6930',
        schedule: { at: item.at, allowWhileIdle: true },
        extra: item.todoId ? { todoId: item.todoId } : {}
      }))
    });
  } catch (err) {
    console.warn('Failed to sync Android task notifications:', err);
  }
}

export async function syncAndroidWidget(todos: TodoItem[]): Promise<void> {
  if (!isNativeAndroid()) return;
  try {
    const payload = JSON.stringify(buildWidgetPayload(todos, new Date()));
    await HustFlowWidget.updateTasks({ payload });
  } catch (err) {
    console.warn('Failed to update Android widget:', err);
  }
}

export async function syncAndroidCalendarWidget(
  events: CalendarEvent[],
  groups: CalendarGroup[],
  manuals: CultivationManual[] = []
): Promise<void> {
  if (!isNativeAndroid()) return;
  try {
    const payload = JSON.stringify(buildCalendarWidgetPayload(events, groups, manuals, new Date()));
    await HustFlowWidget.updateCalendar({ payload });
  } catch (err) {
    console.warn('Failed to update Android calendar widget:', err);
  }
}

export async function consumeWidgetPendingToggles(): Promise<Record<string, boolean>> {
  if (!isNativeAndroid()) return {};
  try {
    const res = await HustFlowWidget.consumePendingToggles();
    return res?.toggles || {};
  } catch {
    return {};
  }
}

export async function consumePendingWidgetTab(): Promise<string | null> {
  if (!isNativeAndroid()) return null;
  try {
    const res = await HustFlowWidget.consumePendingTab();
    return res?.tab || null;
  } catch {
    return null;
  }
}

export function initAndroidLifecycle(handlers: {
  onResume: () => void;
  onOAuthUrl: (url: string) => void;
  onNotificationTap: () => void;
}): () => void {
  if (!isNativeAndroid()) return () => {};

  const handles: Promise<PluginListenerHandle>[] = [];

  StatusBar.setStyle({ style: Style.Light }).catch(() => {});
  StatusBar.setBackgroundColor({ color: '#F7F4EE' }).catch(() => {});

  handles.push(
    CapApp.addListener('appStateChange', ({ isActive }) => {
      if (isActive) handlers.onResume();
    })
  );

  handles.push(
    CapApp.addListener('appUrlOpen', ({ url }) => {
      if (url?.startsWith('com.hustflow.app://oauth')) {
        handlers.onOAuthUrl(url);
      }
    })
  );

  handles.push(
    LocalNotifications.addListener('localNotificationActionPerformed', () => {
      handlers.onNotificationTap();
    })
  );

  return () => {
    for (const p of handles) {
      p.then(h => h.remove()).catch(() => {});
    }
  };
}
