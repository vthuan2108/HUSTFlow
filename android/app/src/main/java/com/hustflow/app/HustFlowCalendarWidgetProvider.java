package com.hustflow.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.widget.RemoteViews;
import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Date;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONObject;

public class HustFlowCalendarWidgetProvider extends AppWidgetProvider {

    public static void refreshAllWidgets(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        ComponentName component = new ComponentName(context, HustFlowCalendarWidgetProvider.class);
        int[] appWidgetIds = manager.getAppWidgetIds(component);
        if (appWidgetIds != null && appWidgetIds.length > 0) {
            manager.notifyAppWidgetViewDataChanged(appWidgetIds, R.id.widget_calendar_list);
            for (int appWidgetId : appWidgetIds) {
                updateAppWidget(context, manager, appWidgetId);
            }
        }
    }

    private static String todayYmd() {
        return new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
    }

    private static JSONObject buildEmptyFallback() {
        Calendar cal = Calendar.getInstance();
        int month = cal.get(Calendar.MONTH) + 1;
        int day = cal.get(Calendar.DAY_OF_MONTH);
        int dow = cal.get(Calendar.DAY_OF_WEEK);
        String weekday = (dow == Calendar.SUNDAY) ? "Chủ nhật" : ("Thứ " + dow);

        JSONObject empty = new JSONObject();
        try {
            empty.put("date", todayYmd());
            empty.put("monthLabel", "THG " + month);
            empty.put("dayNumber", String.valueOf(day));
            empty.put("weekdayLabel", weekday);
            empty.put("total", 0);
            empty.put("events", new JSONArray());
        } catch (Exception ignored) {
        }
        return empty;
    }

    public static JSONObject getTodayCalendarData(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(
            HustFlowWidgetProvider.PREFS_NAME,
            Context.MODE_PRIVATE
        );
        String raw = prefs.getString(HustFlowWidgetProvider.KEY_CALENDAR_DATA, "");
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

        return buildEmptyFallback();
    }

    static void updateAppWidget(Context context, AppWidgetManager appWidgetManager, int appWidgetId) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_calendar);
        JSONObject dayData = getTodayCalendarData(context);

        views.setTextViewText(R.id.widget_cal_month, dayData.optString("monthLabel", "THG"));
        views.setTextViewText(R.id.widget_cal_day, dayData.optString("dayNumber", "--"));
        views.setTextViewText(R.id.widget_cal_weekday, dayData.optString("weekdayLabel", "Hôm nay"));
        int total = dayData.optInt("total", 0);
        views.setTextViewText(R.id.widget_cal_count, total + " lịch");

        Intent serviceIntent = new Intent(context, HustFlowCalendarWidgetService.class);
        serviceIntent.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId);
        serviceIntent.setData(Uri.parse(serviceIntent.toUri(Intent.URI_INTENT_SCHEME)));
        views.setRemoteAdapter(R.id.widget_calendar_list, serviceIntent);
        views.setEmptyView(R.id.widget_calendar_list, R.id.widget_calendar_empty);

        Intent openScheduleIntent = new Intent(context, MainActivity.class);
        openScheduleIntent.putExtra(HustFlowWidgetProvider.EXTRA_OPEN_TAB, "SCHEDULE");
        openScheduleIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent openPendingIntent = PendingIntent.getActivity(
            context,
            201,
            openScheduleIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        views.setOnClickPendingIntent(R.id.widget_calendar_header, openPendingIntent);
        views.setOnClickPendingIntent(R.id.widget_calendar_empty, openPendingIntent);
        views.setPendingIntentTemplate(R.id.widget_calendar_list, openPendingIntent);

        appWidgetManager.updateAppWidget(appWidgetId, views);
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        for (int appWidgetId : appWidgetIds) {
            updateAppWidget(context, appWidgetManager, appWidgetId);
        }
    }
}
