package com.hustflow.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.widget.RemoteViews;
import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Date;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONObject;

public class HustFlowWidgetProvider extends AppWidgetProvider {

    public static final String ACTION_TOGGLE_TASK = "com.hustflow.app.ACTION_TOGGLE_TASK";
    public static final String EXTRA_TODO_ID = "todo_id";
    public static final String EXTRA_OPEN_TAB = "open_tab";
    public static final String PREFS_NAME = "hustflow_widget_prefs";
    public static final String KEY_WIDGET_DATA = "widget_data";
    public static final String KEY_CALENDAR_DATA = "calendar_widget_data";
    public static final String KEY_PENDING_TOGGLES = "pending_toggles";
    public static final String KEY_PENDING_OPEN_TAB = "pending_open_tab";

    public static void refreshAllWidgets(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        ComponentName component = new ComponentName(context, HustFlowWidgetProvider.class);
        int[] appWidgetIds = manager.getAppWidgetIds(component);
        if (appWidgetIds != null && appWidgetIds.length > 0) {
            manager.notifyAppWidgetViewDataChanged(appWidgetIds, R.id.widget_task_list);
            for (int appWidgetId : appWidgetIds) {
                updateAppWidget(context, manager, appWidgetId);
            }
        }
        // Keep the Cute Clock widget's mini task counter synced as well
        HustFlowClockWidgetProvider.refreshAllWidgets(context);
    }

    private static String todayYmd() {
        return new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
    }

    private static String fallbackDateLabel() {
        Calendar cal = Calendar.getInstance();
        int dow = cal.get(Calendar.DAY_OF_WEEK);
        String dayName = (dow == Calendar.SUNDAY) ? "CN" : ("T" + dow);
        String ddmm = new SimpleDateFormat("dd/MM", Locale.US).format(cal.getTime());
        return dayName + ", " + ddmm;
    }

    public static JSONObject getTodayData(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String raw = prefs.getString(KEY_WIDGET_DATA, "");
        String todayKey = todayYmd();

        if (raw != null && !raw.isEmpty()) {
            try {
                JSONObject root = new JSONObject(raw);
                JSONObject byDate = root.optJSONObject("byDate");
                if (byDate != null) {
                    JSONObject todayObj = byDate.optJSONObject(todayKey);
                    if (todayObj != null) {
                        return todayObj;
                    }
                    String defaultDate = root.optString("defaultDate", "");
                    if (!defaultDate.isEmpty()) {
                        JSONObject fallbackObj = byDate.optJSONObject(defaultDate);
                        if (fallbackObj != null) {
                            return fallbackObj;
                        }
                    }
                }
            } catch (Exception ignored) {
            }
        }

        JSONObject empty = new JSONObject();
        try {
            empty.put("date", todayKey);
            empty.put("dateLabel", fallbackDateLabel());
            empty.put("completed", 0);
            empty.put("total", 0);
            empty.put("tasks", new JSONArray());
        } catch (Exception ignored) {
        }
        return empty;
    }

    static void updateAppWidget(Context context, AppWidgetManager appWidgetManager, int appWidgetId) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_hustflow);
        JSONObject dayData = getTodayData(context);

        String dateLabel = dayData.optString("dateLabel", fallbackDateLabel());
        int completed = dayData.optInt("completed", 0);
        int total = dayData.optInt("total", 0);

        views.setTextViewText(R.id.widget_date_label, dateLabel);
        views.setTextViewText(R.id.widget_count_badge, completed + "/" + total);

        Intent serviceIntent = new Intent(context, HustFlowWidgetService.class);
        serviceIntent.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId);
        serviceIntent.setData(Uri.parse(serviceIntent.toUri(Intent.URI_INTENT_SCHEME)));
        views.setRemoteAdapter(R.id.widget_task_list, serviceIntent);
        views.setEmptyView(R.id.widget_task_list, R.id.widget_empty_view);

        Intent openIntent = new Intent(context, MainActivity.class);
        openIntent.putExtra(EXTRA_OPEN_TAB, "TODOS");
        openIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent openPendingIntent = PendingIntent.getActivity(
            context,
            101,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        views.setOnClickPendingIntent(R.id.widget_header, openPendingIntent);
        views.setOnClickPendingIntent(R.id.widget_add_btn, openPendingIntent);
        views.setOnClickPendingIntent(R.id.widget_empty_view, openPendingIntent);

        int toggleFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            toggleFlags |= PendingIntent.FLAG_MUTABLE;
        }
        Intent toggleTemplate = new Intent(context, HustFlowWidgetProvider.class);
        toggleTemplate.setAction(ACTION_TOGGLE_TASK);
        PendingIntent togglePendingIntent = PendingIntent.getBroadcast(
            context,
            102,
            toggleTemplate,
            toggleFlags
        );
        views.setPendingIntentTemplate(R.id.widget_task_list, togglePendingIntent);

        appWidgetManager.updateAppWidget(appWidgetId, views);
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        for (int appWidgetId : appWidgetIds) {
            updateAppWidget(context, appWidgetManager, appWidgetId);
        }
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        if (!ACTION_TOGGLE_TASK.equals(intent.getAction())) {
            return;
        }

        String todoId = intent.getStringExtra(EXTRA_TODO_ID);
        if (todoId == null || todoId.isEmpty()) {
            return;
        }

        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String raw = prefs.getString(KEY_WIDGET_DATA, "");
        if (raw == null || raw.isEmpty()) {
            return;
        }

        try {
            JSONObject root = new JSONObject(raw);
            JSONObject byDate = root.optJSONObject("byDate");
            if (byDate == null) {
                return;
            }

            String targetKey = todayYmd();
            JSONObject dayObj = byDate.optJSONObject(targetKey);
            if (dayObj == null) {
                String fallbackKey = root.optString("defaultDate", "");
                if (!fallbackKey.isEmpty()) {
                    dayObj = byDate.optJSONObject(fallbackKey);
                }
            }
            if (dayObj == null) {
                return;
            }

            JSONArray tasks = dayObj.optJSONArray("tasks");
            if (tasks == null) {
                return;
            }

            boolean found = false;
            boolean nextCompleted = false;
            int completedCount = 0;

            for (int i = 0; i < tasks.length(); i++) {
                JSONObject task = tasks.optJSONObject(i);
                if (task == null) continue;
                boolean currentCompleted = task.optBoolean("isCompleted", false);
                if (todoId.equals(task.optString("id"))) {
                    nextCompleted = !currentCompleted;
                    task.put("isCompleted", nextCompleted);
                    currentCompleted = nextCompleted;
                    found = true;
                }
                if (currentCompleted) {
                    completedCount++;
                }
            }

            if (!found) {
                return;
            }

            dayObj.put("completed", completedCount);

            String rawPending = prefs.getString(KEY_PENDING_TOGGLES, "{}");
            JSONObject pendingToggles;
            try {
                pendingToggles = new JSONObject(rawPending != null && !rawPending.isEmpty() ? rawPending : "{}");
            } catch (Exception e) {
                pendingToggles = new JSONObject();
            }
            pendingToggles.put(todoId, nextCompleted);

            prefs.edit()
                .putString(KEY_WIDGET_DATA, root.toString())
                .putString(KEY_PENDING_TOGGLES, pendingToggles.toString())
                .commit();

            refreshAllWidgets(context);
        } catch (Exception ignored) {
        }
    }
}
