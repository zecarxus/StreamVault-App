package com.zecarxus.streamvault;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;

/**
 * Displays scheduled or immediate native Android notifications for favorite team
 * kickoffs, live match alerts, and StreamVault app notifications.
 */
public class NotificationReceiver extends BroadcastReceiver {
    public static final String CHANNEL_MATCHES = "streamvault_matches";
    public static final String CHANNEL_ALERTS = "streamvault_alerts";

    public static final String EXTRA_NOTIF_ID = "sv_notif_id";
    public static final String EXTRA_TITLE = "sv_notif_title";
    public static final String EXTRA_BODY = "sv_notif_body";
    public static final String EXTRA_CHANNEL = "sv_notif_channel";
    public static final String EXTRA_PAYLOAD = "sv_notif_payload";

    public static void ensureChannels(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null) return;

        NotificationChannel matchChannel = new NotificationChannel(
                CHANNEL_MATCHES,
                "Match Kickoffs & Live Alerts",
                NotificationManager.IMPORTANCE_HIGH
        );
        matchChannel.setDescription("Alerts when your favorite teams are starting or live.");
        matchChannel.enableVibration(true);
        manager.createNotificationChannel(matchChannel);

        NotificationChannel alertChannel = new NotificationChannel(
                CHANNEL_ALERTS,
                "Messages & App Alerts",
                NotificationManager.IMPORTANCE_DEFAULT
        );
        alertChannel.setDescription("New friend messages and StreamVault updates.");
        manager.createNotificationChannel(alertChannel);
    }

    public static boolean hasPostPermission(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            return NotificationManagerCompat.from(context).areNotificationsEnabled();
        }
        return ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS)
                == PackageManager.PERMISSION_GRANTED;
    }

    public static void displayNotification(
            Context context,
            int id,
            String title,
            String body,
            String channelId,
            String payloadJson
    ) {
        ensureChannels(context);
        if (!hasPostPermission(context)) {
            return;
        }

        String resolvedChannel = CHANNEL_MATCHES.equals(channelId) ? CHANNEL_MATCHES : CHANNEL_ALERTS;

        Intent tapIntent = new Intent(context, MainActivity.class);
        tapIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        if (payloadJson != null && !payloadJson.isEmpty()) {
            tapIntent.putExtra(EXTRA_PAYLOAD, payloadJson);
        }

        int pendingFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            pendingFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent contentIntent = PendingIntent.getActivity(context, id, tapIntent, pendingFlags);

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, resolvedChannel)
                .setSmallIcon(R.drawable.ic_stat_streamvault)
                .setContentTitle(title != null ? title : "StreamVault")
                .setContentText(body != null ? body : "")
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body != null ? body : ""))
                .setPriority(CHANNEL_MATCHES.equals(resolvedChannel)
                        ? NotificationCompat.PRIORITY_HIGH
                        : NotificationCompat.PRIORITY_DEFAULT)
                .setAutoCancel(true)
                .setContentIntent(contentIntent);

        try {
            NotificationManagerCompat.from(context).notify(id, builder.build());
        } catch (SecurityException ignored) {
            // Permission revoked concurrently
        }
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        int id = intent.getIntExtra(EXTRA_NOTIF_ID, (int) (System.currentTimeMillis() & 0xfffffff));
        String title = intent.getStringExtra(EXTRA_TITLE);
        String body = intent.getStringExtra(EXTRA_BODY);
        String channel = intent.getStringExtra(EXTRA_CHANNEL);
        String payload = intent.getStringExtra(EXTRA_PAYLOAD);
        displayNotification(context, id, title, body, channel, payload);
    }
}
