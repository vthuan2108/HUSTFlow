package com.hustflow.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;
import org.json.JSONObject;

public class HustFlowClockWidgetProvider extends AppWidgetProvider {

    public static void refreshAllWidgets(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        ComponentName component = new ComponentName(context, HustFlowClockWidgetProvider.class);
        int[] appWidgetIds = manager.getAppWidgetIds(component);
        if (appWidgetIds != null && appWidgetIds.length > 0) {
            for (int appWidgetId : appWidgetIds) {
                updateAppWidget(context, manager, appWidgetId);
            }
        }
    }

    static void updateAppWidget(Context context, AppWidgetManager appWidgetManager, int appWidgetId) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_clock);
        JSONObject dayData = HustFlowWidgetProvider.getTodayData(context);

        int completed = dayData.optInt("completed", 0);
        int total = dayData.optInt("total", 0);

        String pillText;
        String moodText;
        if (total == 0) {
            pillText = "🌿 Thảnh thơi";
            moodText = "· Tận hưởng nhé ✨";
        } else if (completed >= total) {
            pillText = "🎉 Xong " + total + "/" + total;
            moodText = "· Tuyệt vời quá!";
        } else {
            pillText = "✨ " + completed + "/" + total + " việc";
            moodText = "· Cố lên nhé 🌱";
        }

        views.setTextViewText(R.id.widget_clock_task_pill, pillText);
        views.setTextViewText(R.id.widget_clock_mood, moodText);

        Intent openIntent = new Intent(context, MainActivity.class);
        openIntent.putExtra(HustFlowWidgetProvider.EXTRA_OPEN_TAB, "TODOS");
        openIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent openPendingIntent = PendingIntent.getActivity(
            context,
            301,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        views.setOnClickPendingIntent(R.id.widget_clock_root, openPendingIntent);

        appWidgetManager.updateAppWidget(appWidgetId, views);
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        for (int appWidgetId : appWidgetIds) {
            updateAppWidget(context, appWidgetManager, appWidgetId);
        }
    }
}
