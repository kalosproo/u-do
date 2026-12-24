package com.rahulmuttukuru.udo;

import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import java.util.LinkedHashMap;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Rings what the pages queued up. The queue is kept on the phone, so it rings with the app closed and no internet.
 *
 * One alarm is set at a time, for whatever is next: Android caps how many an app may hold. It is set again after each
 * ring, after a restart, after an update and when the clock changes.
 */
public class Reminders extends BroadcastReceiver {

    static final String QUEUE = "reminders";
    static final String TIMER = "timer";
    static final String URL = "url";

    private static final String CHANNEL = "reminders";
    /** The phone was off. After this long, silence is better than old news. */
    private static final long STALE_MS = 4 * 60 * 60 * 1000;

    @Override
    public void onReceive(Context context, Intent intent) {
        ring(context);
    }

    static synchronized void set(Context context, String list, JSONArray items) {
        store(context).edit().putString(list, items.toString()).apply();
        arm(context);
    }

    private static synchronized void ring(Context context) {
        long now = System.currentTimeMillis();
        Map<String, JSONObject> due = new LinkedHashMap<>();

        for (String list : new String[] { QUEUE, TIMER }) {
            JSONArray later = new JSONArray();
            JSONArray items = read(context, list);
            for (int i = 0; i < items.length(); i++) {
                JSONObject item = items.optJSONObject(i);
                long at = item.optLong("at");
                if (at > now) later.put(item);
                else if (now - at < STALE_MS && !(list.equals(TIMER) && MainActivity.visible)) due.put(item.optString("tag"), item);
            }
            store(context).edit().putString(list, later.toString()).apply();
        }

        for (JSONObject item : due.values()) show(context, item);
        arm(context);
    }

    private static void arm(Context context) {
        long next = Long.MAX_VALUE;
        for (String list : new String[] { QUEUE, TIMER }) {
            JSONArray items = read(context, list);
            for (int i = 0; i < items.length(); i++) next = Math.min(next, items.optJSONObject(i).optLong("at"));
        }

        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        PendingIntent ring = PendingIntent.getBroadcast(
            context,
            0,
            new Intent(context, Reminders.class),
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
        );
        if (next == Long.MAX_VALUE) alarms.cancel(ring);
        else if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarms.canScheduleExactAlarms()) {
            alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, ring);
        } else alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, ring);
    }

    /** One of each kind in the shade: a newer "Due now" takes the place of the last one, and pops up again. */
    static void show(Context context, JSONObject item) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        NotificationChannel channel = new NotificationChannel(CHANNEL, "Reminders", NotificationManager.IMPORTANCE_HIGH);
        channel.enableVibration(true);
        manager.createNotificationChannel(channel);
        manager.notify(
            item.optString("tag"),
            0,
            new NotificationCompat.Builder(context, CHANNEL)
                .setSmallIcon(R.drawable.ic_stat_udo)
                .setContentTitle(item.optString("title"))
                .setContentText(item.optString("body"))
                .setStyle(new NotificationCompat.BigTextStyle().bigText(item.optString("body")))
                .setCategory(NotificationCompat.CATEGORY_REMINDER)
                .setContentIntent(open(context, item.optString(URL, "/")))
                .setAutoCancel(true)
                .build()
        );
    }

    static PendingIntent open(Context context, String url) {
        return PendingIntent.getActivity(
            context,
            url.hashCode(),
            new Intent(context, MainActivity.class).putExtra(URL, url),
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
        );
    }

    private static JSONArray read(Context context, String list) {
        try {
            return new JSONArray(store(context).getString(list, "[]"));
        } catch (JSONException unreadable) {
            return new JSONArray();
        }
    }

    private static SharedPreferences store(Context context) {
        return context.getSharedPreferences("reminders", Context.MODE_PRIVATE);
    }
}
