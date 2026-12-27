package com.hustflow.app;

import android.content.Context;
import android.content.SharedPreferences;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONException;

@CapacitorPlugin(name = "HustFlowWidget")
public class HustFlowWidgetPlugin extends Plugin {

    @PluginMethod
    public void updateTasks(PluginCall call) {
        String payload = call.getString("payload", "{}");
        Context context = getContext();
        SharedPreferences prefs = context.getSharedPreferences(
            HustFlowWidgetProvider.PREFS_NAME,
            Context.MODE_PRIVATE
        );
        prefs.edit().putString(HustFlowWidgetProvider.KEY_WIDGET_DATA, payload).commit();
        HustFlowWidgetProvider.refreshAllWidgets(context);
        call.resolve();
    }

    @PluginMethod
    public void updateCalendar(PluginCall call) {
        String payload = call.getString("payload", "{}");
        Context context = getContext();
        SharedPreferences prefs = context.getSharedPreferences(
            HustFlowWidgetProvider.PREFS_NAME,
            Context.MODE_PRIVATE
        );
        prefs.edit().putString(HustFlowWidgetProvider.KEY_CALENDAR_DATA, payload).commit();
        HustFlowCalendarWidgetProvider.refreshAllWidgets(context);
        call.resolve();
    }

    @PluginMethod
    public void consumePendingToggles(PluginCall call) {
        Context context = getContext();
        SharedPreferences prefs = context.getSharedPreferences(
            HustFlowWidgetProvider.PREFS_NAME,
            Context.MODE_PRIVATE
        );
        String raw = prefs.getString(HustFlowWidgetProvider.KEY_PENDING_TOGGLES, "{}");
        prefs.edit().remove(HustFlowWidgetProvider.KEY_PENDING_TOGGLES).apply();

        JSObject toggles;
        try {
            toggles = new JSObject(raw != null && !raw.isEmpty() ? raw : "{}");
        } catch (JSONException e) {
            toggles = new JSObject();
        }

        JSObject result = new JSObject();
        result.put("toggles", toggles);
        call.resolve(result);
    }

    @PluginMethod
    public void consumePendingTab(PluginCall call) {
        Context context = getContext();
        SharedPreferences prefs = context.getSharedPreferences(
            HustFlowWidgetProvider.PREFS_NAME,
            Context.MODE_PRIVATE
        );
        String tab = prefs.getString(HustFlowWidgetProvider.KEY_PENDING_OPEN_TAB, "");
        if (tab != null && !tab.isEmpty()) {
            prefs.edit().remove(HustFlowWidgetProvider.KEY_PENDING_OPEN_TAB).apply();
        }

        JSObject result = new JSObject();
        result.put("tab", tab != null ? tab : "");
        call.resolve(result);
    }
}
