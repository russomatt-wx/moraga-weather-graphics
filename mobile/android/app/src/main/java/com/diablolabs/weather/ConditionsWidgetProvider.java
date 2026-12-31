package com.diablolabs.weather;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.widget.RemoteViews;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

public class ConditionsWidgetProvider extends AppWidgetProvider {
    private static final String FEED = "https://raw.githubusercontent.com/russomatt-wx/moraga-weather-graphics/widget-data/";

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        final PendingResult pending = goAsync();
        new Thread(() -> {
            try {
                for (int id : ids) updateWidget(context, manager, id);
            } finally {
                pending.finish();
            }
        }).start();
    }

    static void updateWidget(Context context, AppWidgetManager manager, int widgetId) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_conditions);
        Intent launch = new Intent(context, MainActivity.class);
        PendingIntent pending = PendingIntent.getActivity(context, 0, launch, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        views.setOnClickPendingIntent(R.id.widget_root, pending);

        SharedPreferences prefs = context.getSharedPreferences("CapacitorStorage", Context.MODE_PRIVATE);
        String townId = prefs.getString("dwl.townId", "moraga");
        String townName = prefs.getString("dwl.town", "Moraga");

        try {
            JSONObject snap = getJson(FEED + townId + ".json");
            JSONObject current = snap.optJSONObject("current");
            String name = snap.optString("name", townName);
            views.setTextViewText(R.id.widget_place, name);
            if (current != null) {
                int temp = current.optInt("temp", Integer.MIN_VALUE);
                views.setTextViewText(R.id.widget_temp, temp == Integer.MIN_VALUE ? "—" : temp + "°");
                views.setTextViewText(R.id.widget_cond, current.optString("condition", "—"));
                views.setTextViewText(R.id.widget_hl, "H " + current.opt("high") + "  L " + current.opt("low"));
            }
            JSONArray alerts = snap.optJSONArray("alerts");
            if (alerts != null && alerts.length() > 0) {
                views.setTextViewText(R.id.widget_alert, alerts.getJSONObject(0).optString("title", "NWS alert"));
            } else {
                views.setTextViewText(R.id.widget_alert, "No NWS alerts");
            }
        } catch (Exception e) {
            views.setTextViewText(R.id.widget_place, townName);
            views.setTextViewText(R.id.widget_temp, "—");
            views.setTextViewText(R.id.widget_cond, "Open the app to refresh");
            views.setTextViewText(R.id.widget_hl, "");
            views.setTextViewText(R.id.widget_alert, "No connection");
        }
        manager.updateAppWidget(widgetId, views);
    }

    private static JSONObject getJson(String url) throws Exception {
        HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
        conn.setConnectTimeout(8000);
        conn.setReadTimeout(8000);
        conn.setRequestProperty("User-Agent", "DiabloLabs-Android-Widget/1.0");
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8))) {
            StringBuilder out = new StringBuilder();
            String line;
            while ((line = reader.readLine()) != null) out.append(line);
            return new JSONObject(out.toString());
        } finally {
            conn.disconnect();
        }
    }
}
