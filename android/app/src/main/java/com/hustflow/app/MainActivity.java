package com.hustflow.app;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.os.Bundle;
import android.view.View;
import androidx.activity.EdgeToEdge;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    private void savePendingTabFromIntent(Intent intent) {
        if (intent == null) return;
        String tab = intent.getStringExtra(HustFlowWidgetProvider.EXTRA_OPEN_TAB);
        if (tab != null && !tab.isEmpty()) {
            SharedPreferences prefs = getSharedPreferences(
                HustFlowWidgetProvider.PREFS_NAME,
                Context.MODE_PRIVATE
            );
            prefs.edit().putString(HustFlowWidgetProvider.KEY_PENDING_OPEN_TAB, tab).apply();
            intent.removeExtra(HustFlowWidgetProvider.EXTRA_OPEN_TAB);
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(HustFlowWidgetPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        savePendingTabFromIntent(getIntent());

        View rootView = findViewById(android.R.id.content);
        if (rootView != null) {
            rootView.setBackgroundColor(Color.parseColor("#FBF8F2"));
            ViewCompat.setOnApplyWindowInsetsListener(rootView, (v, windowInsets) -> {
                Insets insets = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                );
                v.setPadding(insets.left, insets.top, insets.right, insets.bottom);
                return WindowInsetsCompat.CONSUMED;
            });
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        savePendingTabFromIntent(intent);
    }
}
