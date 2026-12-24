package com.rahulmuttukuru.udo;

import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;
import androidx.core.splashscreen.SplashScreen;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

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
        getBridge().addWebViewListener(new WebViewListener() {
            /** Android took the pages' memory back, usually while another app was open. Draw them again; unhandled, the app closes. */
            @Override
            public boolean onRenderProcessGone(WebView pages, RenderProcessGoneDetail detail) {
                if (detail.didCrash()) return false;
                recreate();
                return true;
            }
        });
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
