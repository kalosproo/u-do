package com.rahulmuttukuru.udo;

import android.Manifest;
import android.content.Intent;
import android.os.Build;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import org.json.JSONArray;
import org.json.JSONException;

/** What the pages can ask the phone for. The other end is src/app/phone.js. */
@CapacitorPlugin(
    name = "Phone",
    permissions = @Permission(strings = { Manifest.permission.POST_NOTIFICATIONS }, alias = PhonePlugin.NOTIFICATIONS)
)
public class PhonePlugin extends Plugin {

    static final String NOTIFICATIONS = "notifications";

    @PluginMethod
    public void canNotify(PluginCall call) {
        call.resolve(new JSObject().put("allowed", allowed()));
    }

    /** Before Android 13 there is nothing to ask: notifications are on until switched off. */
    @PluginMethod
    public void askToNotify(PluginCall call) {
        if (allowed() || Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) canNotify(call);
        else requestPermissionForAlias(NOTIFICATIONS, call, "asked");
    }

    @PermissionCallback
    private void asked(PluginCall call) {
        canNotify(call);
    }

    @PluginMethod
    public void setReminders(PluginCall call) {
        Reminders.set(getContext(), Reminders.QUEUE, call.getArray("items"));
        call.resolve();
    }

    /** The running timer: a countdown in the shade, and a ring when it ends. No end clears both. */
    @PluginMethod
    public void setTimer(PluginCall call) throws JSONException {
        JSObject end = call.getObject("end");
        JSONArray items = new JSONArray();
        if (end != null) items.put(end);
        Reminders.set(getContext(), Reminders.TIMER, items);

        if (end == null) FocusService.stop(getContext());
        else FocusService.show(getContext(), call.getString("label"), end.getLong("at"));
        call.resolve();
    }

    @PluginMethod
    public void notifyNow(PluginCall call) {
        Reminders.show(getContext(), call.getData());
        call.resolve();
    }

    @PluginMethod
    public void keepAwake(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on"));
        getActivity().runOnUiThread(() -> getBridge().getWebView().setKeepScreenOn(on));
        call.resolve();
    }

    @PluginMethod
    public void ready(PluginCall call) {
        MainActivity.ready = true;
        call.resolve();
    }

    /** A notification was tapped, with the app open or not. Reopening from Recents replays the old tap; ignore that. */
    @Override
    protected void handleOnNewIntent(Intent intent) {
        String url = intent.getStringExtra(Reminders.URL);
        if (url == null || (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;
        intent.removeExtra(Reminders.URL);
        notifyListeners("open", new JSObject().put("url", url), true);
    }

    private boolean allowed() {
        return NotificationManagerCompat.from(getContext()).areNotificationsEnabled();
    }
}
