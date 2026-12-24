package com.rahulmuttukuru.udo;

import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import androidx.core.splashscreen.SplashScreen;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    private static final long SPLASH_LIMIT_MS = 4000;

    /** On screen right now, so the timer's own page is already saying it. */
    static boolean visible = false;
    /** The first page has drawn; until then the splash stays, instead of a blank flash. */
    static volatile boolean ready = false;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        ready = false;
        SplashScreen.installSplashScreen(this).setKeepOnScreenCondition(() -> !ready);
        new Handler(Looper.getMainLooper()).postDelayed(() -> ready = true, SPLASH_LIMIT_MS);
        registerPlugin(PhonePlugin.class);
        super.onCreate(savedInstanceState);
    }

    @Override
    public void onResume() {
        super.onResume();
        visible = true;
    }

    @Override
    public void onPause() {
        super.onPause();
        visible = false;
    }
}
