package com.zecarxus.streamvault;

import android.content.pm.ActivityInfo;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.WebSettings;
import android.webkit.WebView;

import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private volatile boolean immersiveFullscreenEnabled = false;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Register our custom native plugin before super.onCreate initializes the bridge
        registerPlugin(StreamVaultNativePlugin.class);
        super.onCreate(savedInstanceState);

        try {
            NotificationReceiver.ensureChannels(this);
        } catch (Exception ignored) {
            // Keep app launch resilient even if notification channel setup fails on older ROMs
        }

        try {
            LocalStreamRelayServer.getInstance().start();
        } catch (Exception ignored) {
            // Relay can be restarted lazily when playback starts
        }

        // Allow WebView (loaded over HTTPS from Vercel) to fetch from our in-process
        // 127.0.0.1 OkHttp relay while network_security_config blocks cleartext everywhere else.
        if (this.bridge != null) {
            WebView webView = this.bridge.getWebView();
            if (webView != null) {
                WebSettings settings = webView.getSettings();
                settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
                settings.setMediaPlaybackRequiresUserGesture(false);
            }
        }
    }

    public void setImmersiveFullscreen(boolean enabled) {
        immersiveFullscreenEnabled = enabled;
        runOnUiThread(() -> applyImmersiveFullscreen(enabled));
    }

    @SuppressWarnings("deprecation")
    private void applyImmersiveFullscreen(boolean enabled) {
        Window window = getWindow();
        if (window == null) return;
        View decorView = window.getDecorView();

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams lp = window.getAttributes();
            lp.layoutInDisplayCutoutMode = enabled
                    ? WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
                    : WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_DEFAULT;
            window.setAttributes(lp);
        }

        // Keep the app/window canvas black so a transient or OEM-managed system-bar
        // region never appears as a contrasting grey strip beside the video.
        window.setBackgroundDrawableResource(android.R.color.black);
        window.setNavigationBarColor(Color.BLACK);
        window.setStatusBarColor(Color.BLACK);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.setNavigationBarContrastEnforced(false);
            window.setStatusBarContrastEnforced(false);
            window.setNavigationBarDividerColor(Color.BLACK);
        }

        WindowCompat.setDecorFitsSystemWindows(window, !enabled);
        WindowInsetsControllerCompat controller =
                WindowCompat.getInsetsController(window, decorView);

        if (enabled) {
            window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            if (controller != null) {
                controller.setSystemBarsBehavior(
                        WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                );
                controller.hide(WindowInsetsCompat.Type.systemBars());
            }
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
                decorView.setSystemUiVisibility(
                        View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                                | View.SYSTEM_UI_FLAG_FULLSCREEN
                                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                                | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                );
            }
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
        } else {
            window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            if (controller != null) {
                controller.show(WindowInsetsCompat.Type.systemBars());
            }
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
                decorView.setSystemUiVisibility(View.SYSTEM_UI_FLAG_VISIBLE);
            }
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus && immersiveFullscreenEnabled) {
            applyImmersiveFullscreen(true);
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        if (immersiveFullscreenEnabled) {
            applyImmersiveFullscreen(true);
        }
    }

    @Override
    public void onDestroy() {
        LocalStreamRelayServer.getInstance().stop();
        super.onDestroy();
    }
}
