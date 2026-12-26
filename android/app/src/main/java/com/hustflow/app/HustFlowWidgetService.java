package com.hustflow.app;

import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Paint;
import android.view.View;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;
import org.json.JSONArray;
import org.json.JSONObject;

public class HustFlowWidgetService extends RemoteViewsService {

    @Override
    public RemoteViewsFactory onGetViewFactory(Intent intent) {
        return new HustFlowWidgetFactory(this.getApplicationContext());
    }

    private static class HustFlowWidgetFactory implements RemoteViewsFactory {
        private final Context context;
        private JSONArray tasks = new JSONArray();

        HustFlowWidgetFactory(Context context) {
            this.context = context;
        }

        @Override
        public void onCreate() {
            loadTasks();
        }

        @Override
        public void onDataSetChanged() {
            loadTasks();
        }

        private void loadTasks() {
            JSONObject dayData = HustFlowWidgetProvider.getTodayData(context);
            JSONArray loaded = dayData.optJSONArray("tasks");
            tasks = loaded != null ? loaded : new JSONArray();
        }

        @Override
        public void onDestroy() {
            tasks = new JSONArray();
        }

        @Override
        public int getCount() {
            return tasks.length();
        }

        @Override
        public RemoteViews getViewAt(int position) {
            if (position < 0 || position >= tasks.length()) {
                return null;
            }

            JSONObject task = tasks.optJSONObject(position);
            if (task == null) {
                return null;
            }

            String id = task.optString("id", "");
            String title = task.optString("title", "");
            String project = task.optString("project", "");
            String reminderTime = task.optString("reminderTime", "");
            boolean isCompleted = task.optBoolean("isCompleted", false);

            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_task_item);
            views.setImageViewResource(
                R.id.widget_item_checkbox,
                isCompleted ? R.drawable.ic_check_circle : R.drawable.ic_circle_outline
            );

            views.setTextViewText(R.id.widget_item_title, title);
            views.setTextColor(
                R.id.widget_item_title,
                Color.parseColor(isCompleted ? "#8A8177" : "#2C2825")
            );
            views.setInt(
                R.id.widget_item_title,
                "setPaintFlags",
                isCompleted ? (Paint.ANTI_ALIAS_FLAG | Paint.STRIKE_THRU_TEXT_FLAG) : Paint.ANTI_ALIAS_FLAG
            );

            StringBuilder meta = new StringBuilder();
            if (!reminderTime.isEmpty()) {
                meta.append(reminderTime);
            }
            if (!project.isEmpty()) {
                if (meta.length() > 0) meta.append(" · ");
                meta.append(project);
            }

            if (meta.length() > 0) {
                views.setViewVisibility(R.id.widget_item_meta, View.VISIBLE);
                views.setTextViewText(R.id.widget_item_meta, meta.toString());
            } else {
                views.setViewVisibility(R.id.widget_item_meta, View.GONE);
            }

            Intent fillIn = new Intent();
            fillIn.putExtra(HustFlowWidgetProvider.EXTRA_TODO_ID, id);
            views.setOnClickFillInIntent(R.id.widget_item_root, fillIn);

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
