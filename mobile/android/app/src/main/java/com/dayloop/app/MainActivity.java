package com.dayloop.app;

import android.os.Bundle;
import android.content.Intent;
import android.webkit.WebSettings;
import androidx.core.splashscreen.SplashScreen;
import com.getcapacitor.BridgeActivity;

// Android back presses are handled by @capacitor/app in the React router.
public class MainActivity extends BridgeActivity {
    @Override protected void onNewIntent(Intent intent) {
        setIntent(intent);
        super.onNewIntent(intent);
    }
    @Override
    public void onCreate(Bundle savedInstanceState) {
        SplashScreen.installSplashScreen(this);
        registerPlugin(DayLoopGoogleSignInPlugin.class);
        registerPlugin(DayLoopUpdaterPlugin.class);
        registerPlugin(DayLoopLocalMediaPlugin.class);
        registerPlugin(DayLoopNotificationPlugin.class);
        super.onCreate(savedInstanceState);
        NativeAlerts.migrateLegacyTaskCards(this);

        // Keep the native app at its responsive layout scale. Do not intercept
        // touch events: scrolling, swipes and interactive chart gestures still work.
        WebSettings settings = getBridge().getWebView().getSettings();
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
    }
}
