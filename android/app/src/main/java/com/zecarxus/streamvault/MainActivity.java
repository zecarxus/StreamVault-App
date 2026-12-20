package com.zecarxus.streamvault;

import android.os.Bundle;
import android.webkit.WebSettings;
import android.webkit.WebView;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Register our custom native plugin before super.onCreate initializes the bridge
        registerPlugin(StreamVaultNativePlugin.class);
        super.onCreate(savedInstanceState);

        NotificationReceiver.ensureChannels(this);
        LocalStreamRelayServer.getInstance().start();

        // Allow WebView (loaded over HTTPS from Render) to fetch from our in-process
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

    @Override
    public void onDestroy() {
        LocalStreamRelayServer.getInstance().stop();
        super.onDestroy();
    }
}

