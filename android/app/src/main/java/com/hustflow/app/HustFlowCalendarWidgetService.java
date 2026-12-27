package com.hustflow.app;

import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.view.View;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;
import org.json.JSONArray;
import org.json.JSONObject;

public class HustFlowCalendarWidgetService extends RemoteViewsService {

    @Override
    public RemoteViewsFactory onGetViewFactory(Intent intent) {
        return new HustFlowCalendarWidgetFactory(this.getApplicationContext());
    }

    private static class HustFlowCalendarWidgetFactory implements RemoteViewsFactory {
        private final Context context;
        private JSONArray events = new JSONArray();

        HustFlowCalendarWidgetFactory(Context context) {
            this.context = context;
        }

        @Override
        public void onCreate() {
            loadEvents();
        }

        @Override
        public void onDataSetChanged() {
            loadEvents();
        }

        private void loadEvents() {
            JSONObject dayData = HustFlowCalendarWidgetProvider.getTodayCalendarData(context);
            JSONArray loaded = dayData.optJSONArray("events");
            events = loaded != null ? loaded : new JSONArray();
        }

        @Override
        public void onDestroy() {
            events = new JSONArray();
        }

        @Override
        public int getCount() {
            return events.length();
        }

        @Override
        public RemoteViews getViewAt(int position) {
            if (position < 0 || position >= events.length()) {
                return null;
            }

            JSONObject event = events.optJSONObject(position);
            if (event == null) {
                return null;
            }

            String title = event.optString("title", "Sự kiện");
            String timeRange = event.optString("timeRange", "");
            String subtitle = event.optString("subtitle", "");
            String colorHex = event.optString("color", "#2E6930");

            int parsedColor;
            try {
                parsedColor = Color.parseColor(colorHex);
            } catch (Exception e) {
                parsedColor = Color.parseColor("#2E6930");
            }

            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_calendar_item);
            views.setInt(R.id.widget_cal_color_bar, "setColorFilter", parsedColor);
            views.setTextViewText(R.id.widget_cal_time, timeRange);
            views.setTextViewText(R.id.widget_cal_title, title);

            if (!subtitle.isEmpty()) {
                views.setViewVisibility(R.id.widget_cal_subtitle, View.VISIBLE);
                views.setTextViewText(R.id.widget_cal_subtitle, subtitle);
            } else {
                views.setViewVisibility(R.id.widget_cal_subtitle, View.GONE);
            }

            views.setOnClickFillInIntent(R.id.widget_cal_item_root, new Intent());
            return views;
        }

        @Override
        public RemoteViews getLoadingView() {
            return null;
        }

        @Override
        public int getViewTypeCount() {
            return 1;
        }

        @Override
        public long getItemId(int position) {
            return position;
        }

        @Override
        public boolean hasStableIds() {
            return false;
        }
    }
}
