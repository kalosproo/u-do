package com.rahulmuttukuru.udo;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.IBinder;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;

/**
 * The focus countdown in the notification shade. Being a foreground service, it also keeps the timer's sound playing
 * while another app is open or the screen is off.
 */
public class FocusService extends Service {

    private static final String CHANNEL = "focus";
    private static final int ID = 1;
    private static boolean running = false;

    static void show(Context context, String label, long endsAt) {
        // Focus turns into a break while the app may be in the background, where Android allows an update but not a start.
        if (running) {
            context.getSystemService(NotificationManager.class).notify(ID, countdown(context, label, endsAt));
            return;
        }
        try {
            ContextCompat.startForegroundService(
                context,
                new Intent(context, FocusService.class).putExtra("label", label).putExtra("endsAt", endsAt)
            );
        } catch (IllegalStateException inBackground) {
            // No countdown then; the ring at the end is already set.
        }
    }

    static void stop(Context context) {
        context.stopService(new Intent(context, FocusService.class));
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        running = true;
        ServiceCompat.startForeground(
            this,
            ID,
            countdown(this, intent.getStringExtra("label"), intent.getLongExtra("endsAt", 0)),
            ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
        );
        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        running = false;
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private static Notification countdown(Context context, String label, long endsAt) {
        context
            .getSystemService(NotificationManager.class)
            .createNotificationChannel(new NotificationChannel(CHANNEL, "Focus timer", NotificationManager.IMPORTANCE_LOW));
        return new NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_udo)
            .setContentTitle(label)
            .setWhen(endsAt)
            .setShowWhen(true)
            .setUsesChronometer(true)
            .setChronometerCountDown(true)
            .setOngoing(true)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .setCategory(NotificationCompat.CATEGORY_STOPWATCH)
            .setContentIntent(Reminders.open(context, "/focus"))
            .build();
    }
}
