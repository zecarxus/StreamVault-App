package com.zecarxus.streamvault;

import android.Manifest;
import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.app.NotificationManagerCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import org.json.JSONObject;

import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Capacitor bridge exposing the in-device OkHttp direct stream relay and
 * native Android notification APIs (permissions, instant alerts, kickoff reminders).
 */
@CapacitorPlugin(
        name = "StreamVaultNative",
        permissions = {
                @Permission(
                        alias = "notifications",
                        strings = {Manifest.permission.POST_NOTIFICATIONS}
                )
        }
)
public class StreamVaultNativePlugin extends Plugin {
    private static final String PERM_ALIAS = "notifications";
    private final LanTvCastManager tvCastManager = new LanTvCastManager();
    private final ExecutorService tvExecutor = Executors.newCachedThreadPool(r -> {
        Thread t = new Thread(r, "sv-tv-cast");
        t.setDaemon(true);
        return t;
    });

    @Override
    public void load() {
        NotificationReceiver.ensureChannels(getContext());
        LocalStreamRelayServer.getInstance().start();
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        if (intent == null) return;
        String payload = intent.getStringExtra(NotificationReceiver.EXTRA_PAYLOAD);
        if (payload == null || payload.isEmpty()) return;
        intent.removeExtra(NotificationReceiver.EXTRA_PAYLOAD);

        JSObject eventData = new JSObject();
        try {
            eventData.put("payload", new JSONObject(payload));
        } catch (Exception e) {
            eventData.put("rawPayload", payload);
        }
        notifyListeners("notificationTap", eventData, true);
    }

    @PluginMethod
    public void getRelayStatus(PluginCall call) {
        LocalStreamRelayServer relay = LocalStreamRelayServer.getInstance();
        JSObject ret = new JSObject();
        ret.put("running", relay.isRunning());
        ret.put("port", relay.getPort());
        ret.put("baseUrl", relay.getBaseUrl());
        call.resolve(ret);
    }

    @PluginMethod
    public void startRelay(PluginCall call) {
        LocalStreamRelayServer relay = LocalStreamRelayServer.getInstance();
        boolean ok = relay.start();
        JSObject ret = new JSObject();
        ret.put("running", ok && relay.isRunning());
        ret.put("port", relay.getPort());
        ret.put("baseUrl", relay.getBaseUrl());
        call.resolve(ret);
    }

    @PluginMethod
    public void buildRelayUrl(PluginCall call) {
        String url = call.getString("url", "");
        String ref = call.getString("ref", null);
        boolean isHls = Boolean.TRUE.equals(call.getBoolean("isHls", false));
        boolean isSegment = Boolean.TRUE.equals(call.getBoolean("isSegment", false));

        if (url == null || url.trim().isEmpty()) {
            call.reject("Missing url parameter.");
            return;
        }

        LocalStreamRelayServer relay = LocalStreamRelayServer.getInstance();
        String relayUrl = relay.buildRelayUrl(url, ref, isHls, isSegment);
        if (relayUrl.isEmpty()) {
            call.reject("Local stream relay is unavailable.");
            return;
        }

        JSObject ret = new JSObject();
        ret.put("relayUrl", relayUrl);
        ret.put("port", relay.getPort());
        call.resolve(ret);
    }

    @PluginMethod
    public void getNotificationPermission(PluginCall call) {
        JSObject ret = new JSObject();
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            boolean enabled = NotificationManagerCompat.from(getContext()).areNotificationsEnabled();
            ret.put("permission", enabled ? "granted" : "denied");
            call.resolve(ret);
            return;
        }

        PermissionState state = getPermissionState(PERM_ALIAS);
        if (state == PermissionState.GRANTED) {
            ret.put("permission", "granted");
        } else if (state == PermissionState.DENIED) {
            ret.put("permission", "denied");
        } else {
            ret.put("permission", "default");
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            boolean enabled = NotificationManagerCompat.from(getContext()).areNotificationsEnabled();
            JSObject ret = new JSObject();
            ret.put("permission", enabled ? "granted" : "denied");
            call.resolve(ret);
            return;
        }

        if (getPermissionState(PERM_ALIAS) == PermissionState.GRANTED) {
            JSObject ret = new JSObject();
            ret.put("permission", "granted");
            call.resolve(ret);
            return;
        }

        requestPermissionForAlias(PERM_ALIAS, call, "notificationPermissionCallback");
    }

    @PermissionCallback
    private void notificationPermissionCallback(PluginCall call) {
        JSObject ret = new JSObject();
        PermissionState state = getPermissionState(PERM_ALIAS);
        if (state == PermissionState.GRANTED) {
            ret.put("permission", "granted");
        } else if (state == PermissionState.DENIED) {
            ret.put("permission", "denied");
        } else {
            ret.put("permission", "default");
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void showNotification(PluginCall call) {
        int id = call.getInt("id", (int) (System.currentTimeMillis() & 0xfffffff));
        String title = call.getString("title", "StreamVault");
        String body = call.getString("body", "");
        String channel = call.getString("channel", NotificationReceiver.CHANNEL_ALERTS);
        JSObject payload = call.getObject("payload");
        String payloadJson = payload != null ? payload.toString() : null;

        NotificationReceiver.displayNotification(getContext(), id, title, body, channel, payloadJson);

        JSObject ret = new JSObject();
        ret.put("shown", NotificationReceiver.hasPostPermission(getContext()));
        ret.put("id", id);
        call.resolve(ret);
    }

    @PluginMethod
    public void scheduleNotification(PluginCall call) {
        int id = call.getInt("id", (int) (System.currentTimeMillis() & 0xfffffff));
        String title = call.getString("title", "StreamVault");
        String body = call.getString("body", "");
        String channel = call.getString("channel", NotificationReceiver.CHANNEL_MATCHES);
        Long triggerAtMs = call.getLong("triggerAtMs", null);
        JSObject payload = call.getObject("payload");
        String payloadJson = payload != null ? payload.toString() : null;

        if (triggerAtMs == null || triggerAtMs <= System.currentTimeMillis()) {
            NotificationReceiver.displayNotification(getContext(), id, title, body, channel, payloadJson);
            JSObject ret = new JSObject();
            ret.put("scheduled", true);
            ret.put("id", id);
            call.resolve(ret);
            return;
        }

        Context ctx = getContext();
        NotificationReceiver.ensureChannels(ctx);
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (am == null) {
            call.reject("AlarmManager unavailable.");
            return;
        }

        Intent intent = new Intent(ctx, NotificationReceiver.class);
        intent.putExtra(NotificationReceiver.EXTRA_NOTIF_ID, id);
        intent.putExtra(NotificationReceiver.EXTRA_TITLE, title);
        intent.putExtra(NotificationReceiver.EXTRA_BODY, body);
        intent.putExtra(NotificationReceiver.EXTRA_CHANNEL, channel);
        if (payloadJson != null) {
            intent.putExtra(NotificationReceiver.EXTRA_PAYLOAD, payloadJson);
        }

        int pendingFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            pendingFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent pi = PendingIntent.getBroadcast(ctx, id, intent, pendingFlags);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
        } else {
            am.set(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
        }

        JSObject ret = new JSObject();
        ret.put("scheduled", true);
        ret.put("id", id);
        call.resolve(ret);
    }

    @PluginMethod
    public void cancelNotification(PluginCall call) {
        Integer id = call.getInt("id", null);
        if (id == null) {
            call.reject("Missing id parameter.");
            return;
        }

        Context ctx = getContext();
        NotificationManagerCompat.from(ctx).cancel(id);

        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (am != null) {
            Intent intent = new Intent(ctx, NotificationReceiver.class);
            int pendingFlags = PendingIntent.FLAG_NO_CREATE;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                pendingFlags |= PendingIntent.FLAG_IMMUTABLE;
            }
            PendingIntent existing = PendingIntent.getBroadcast(ctx, id, intent, pendingFlags);
            if (existing != null) {
                am.cancel(existing);
                existing.cancel();
            }
        }

        JSObject ret = new JSObject();
        ret.put("cancelled", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void getAppInfo(PluginCall call) {
        try {
            Context ctx = getContext();
            PackageManager pm = ctx.getPackageManager();
            PackageInfo info = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                    ? pm.getPackageInfo(ctx.getPackageName(), PackageManager.PackageInfoFlags.of(0))
                    : pm.getPackageInfo(ctx.getPackageName(), 0);
            long versionCode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                    ? info.getLongVersionCode()
                    : info.versionCode;
            JSObject ret = new JSObject();
            ret.put("versionName", info.versionName != null ? info.versionName : "1.0.0");
            ret.put("versionCode", versionCode);
            ret.put("packageName", ctx.getPackageName());
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Unable to read app info.");
        }
    }

    @PluginMethod
    public void openExternalUrl(PluginCall call) {
        String rawUrl = call.getString("url", "");
        if (rawUrl == null || rawUrl.trim().isEmpty()) {
            call.reject("Missing url parameter.");
            return;
        }
        try {
            Uri uri = Uri.parse(rawUrl.trim());
            String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase() : "";
            if (!"https".equals(scheme) && !"http".equals(scheme)) {
                call.reject("Only http/https URLs are supported.");
                return;
            }
            Intent intent = new Intent(Intent.ACTION_VIEW, uri);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            JSObject ret = new JSObject();
            ret.put("opened", true);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Unable to open external link.");
        }
    }

    @PluginMethod
    public void setImmersiveFullscreen(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        try {
            if (getActivity() instanceof MainActivity) {
                ((MainActivity) getActivity()).setImmersiveFullscreen(enabled);
                JSObject ret = new JSObject();
                ret.put("enabled", enabled);
                call.resolve(ret);
                return;
            }
            call.reject("MainActivity unavailable.");
        } catch (Exception e) {
            call.reject("Unable to update fullscreen mode.");
        }
    }

    @PluginMethod
    public void startLanTvShare(PluginCall call) {
        String url = call.getString("url", "");
        String ref = call.getString("ref", null);
        String title = call.getString("title", "StreamVault TV");
        boolean isHls = Boolean.TRUE.equals(call.getBoolean("isHls", false));

        if (url == null || url.trim().isEmpty()) {
            call.reject("Missing url parameter.");
            return;
        }

        try {
            LocalStreamRelayServer.LanShareInfo info =
                    LocalStreamRelayServer.getInstance().startLanTvShare(url, ref, title, isHls);
            JSObject ret = new JSObject();
            ret.put("active", info.active);
            ret.put("lanIp", info.lanIp);
            ret.put("port", info.port);
            ret.put("watchUrl", info.watchUrl);
            ret.put("streamUrl", info.streamUrl);
            ret.put("title", info.title);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject(e.getMessage() != null ? e.getMessage() : "Unable to start Wi-Fi TV Share.");
        }
    }

    @PluginMethod
    public void stopLanTvShare(PluginCall call) {
        LocalStreamRelayServer.getInstance().stopLanTvShare();
        JSObject ret = new JSObject();
        ret.put("active", false);
        call.resolve(ret);
    }

    @PluginMethod
    public void getLanTvShareStatus(PluginCall call) {
        LocalStreamRelayServer.LanShareInfo info =
                LocalStreamRelayServer.getInstance().getLanTvShareInfo();
        JSObject ret = new JSObject();
        ret.put("active", info.active);
        ret.put("lanIp", info.lanIp);
        ret.put("port", info.port);
        ret.put("watchUrl", info.watchUrl);
        ret.put("streamUrl", info.streamUrl);
        ret.put("title", info.title);
        call.resolve(ret);
    }

    @PluginMethod
    public void openScreenCastSettings(PluginCall call) {
        Context ctx = getContext();
        String[] actions = new String[]{
                Settings.ACTION_CAST_SETTINGS,
                "com.samsung.wfd.LAUNCH_WFD_PICKER_DLG",
                Settings.ACTION_DISPLAY_SETTINGS,
                Settings.ACTION_SETTINGS
        };
        for (String action : actions) {
            try {
                Intent intent = new Intent(action);
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                if (intent.resolveActivity(ctx.getPackageManager()) != null) {
                    ctx.startActivity(intent);
                    JSObject ret = new JSObject();
                    ret.put("opened", true);
                    ret.put("action", action);
                    call.resolve(ret);
                    return;
                }
            } catch (Exception ignored) {
                // Try next system mirroring intent
            }
        }
        call.reject("Could not open phone screen mirroring settings.");
    }

    @PluginMethod
    public void openStreamInExternalApp(PluginCall call) {
        String rawUrl = call.getString("url", "");
        String title = call.getString("title", "StreamVault");
        String mode = call.getString("mode", "view");
        String mime = call.getString("mimeType", "video/*");

        if (rawUrl == null || rawUrl.trim().isEmpty()) {
            call.reject("Missing url parameter.");
            return;
        }

        try {
            Uri uri = Uri.parse(rawUrl.trim());
            String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase() : "";
            if (!"http".equals(scheme) && !"https".equals(scheme)) {
                call.reject("Only http/https URLs are supported.");
                return;
            }

            Context ctx = getContext();
            Intent chooser;
            if ("share".equalsIgnoreCase(mode)) {
                Intent sendIntent = new Intent(Intent.ACTION_SEND);
                sendIntent.setType("text/plain");
                sendIntent.putExtra(Intent.EXTRA_SUBJECT, title);
                sendIntent.putExtra(Intent.EXTRA_TEXT, rawUrl.trim());
                chooser = Intent.createChooser(sendIntent, "Send TV Stream Link");
            } else {
                Intent viewIntent = new Intent(Intent.ACTION_VIEW);
                viewIntent.setDataAndType(uri, mime != null && !mime.isEmpty() ? mime : "video/*");
                viewIntent.putExtra("title", title);
                chooser = Intent.createChooser(viewIntent, "Open in TV Cast / Video App");
            }
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(chooser);

            JSObject ret = new JSObject();
            ret.put("opened", true);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("No compatible Cast or video app found on this phone.");
        }
    }

    @PluginMethod
    public void discoverTvDevices(PluginCall call) {
        int timeoutMs = call.getInt("timeoutMs", 3200);
        Context ctx = getContext();
        tvExecutor.execute(() -> {
            try {
                List<LanTvCastManager.TvDevice> devices = tvCastManager.discoverDevices(ctx, timeoutMs);
                JSArray arr = new JSArray();
                for (LanTvCastManager.TvDevice d : devices) {
                    JSObject obj = new JSObject();
                    obj.put("id", d.id);
                    obj.put("name", d.name);
                    obj.put("manufacturer", d.manufacturer);
                    obj.put("model", d.model);
                    obj.put("location", d.location);
                    obj.put("controlUrl", d.controlUrl);
                    obj.put("canDirectCast", d.canDirectCast);
                    obj.put("protocol", d.protocol);
                    arr.put(obj);
                }
                JSObject ret = new JSObject();
                ret.put("devices", arr);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "Unable to scan Wi-Fi for TVs.");
            }
        });
    }

    @PluginMethod
    public void castToTvDevice(PluginCall call) {
        String controlUrl = call.getString("controlUrl", "");
        String streamUrl = call.getString("streamUrl", "");
        String title = call.getString("title", "StreamVault");
        String mimeType = call.getString("mimeType", "video/mp4");

        if (controlUrl == null || controlUrl.trim().isEmpty()) {
            call.reject("Selected TV does not support direct Wi-Fi casting.");
            return;
        }
        if (streamUrl == null || streamUrl.trim().isEmpty()) {
            call.reject("Missing Wi-Fi stream URL.");
            return;
        }

        tvExecutor.execute(() -> {
            try {
                String msg = tvCastManager.castStreamToTv(controlUrl, streamUrl, title, mimeType);
                JSObject ret = new JSObject();
                ret.put("ok", true);
                ret.put("message", msg);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "Failed to start playback on TV.");
            }
        });
    }

    @PluginMethod
    public void controlTvDevice(PluginCall call) {
        String controlUrl = call.getString("controlUrl", "");
        String action = call.getString("action", "");
        if (controlUrl == null || controlUrl.trim().isEmpty() || action == null || action.trim().isEmpty()) {
            call.reject("Missing control parameters.");
            return;
        }
        tvExecutor.execute(() -> {
            try {
                tvCastManager.sendTransportCommand(controlUrl, action);
                JSObject ret = new JSObject();
                ret.put("ok", true);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "TV rejected command.");
            }
        });
    }
}
