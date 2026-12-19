package com.dayloop.app;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import androidx.core.app.RemoteInput;
import androidx.work.Constraints;
import androidx.work.Data;
import androidx.work.ExistingWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.WorkManager;
import org.json.JSONObject;

public class DayLoopNotificationReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context context, Intent intent) {
        try {
            JSONObject alert = new JSONObject(intent.getStringExtra("alert"));
            NativeAlerts.validate(context, alert);
            String action = intent.getStringExtra("action");
            if ("task".equals(alert.getString("kind"))) {
                if ("skip".equals(action)) { NativeAlerts.cancel(context, alert); return; }
                if ("complete".equals(action)) return; // Retired action on a previously delivered card.
            }
            if ("clear".equals(action)) { NativeAlerts.cancel(context, alert); return; }
            if ("snooze".equals(action) && "habit".equals(alert.getString("kind"))) {
                NativeAlerts.cancel(context, alert);
                alert.put("when", System.currentTimeMillis() + 15 * 60000L);
                NativeAlerts.schedule(context, alert);
                return;
            }
            if ("decline".equals(action) && !"habit".equals(alert.getString("kind"))) return;
            if (!"decline".equals(action) && !"complete".equals(action) && !"skip".equals(action) && !"reschedule".equals(action)) return;
            Bundle results = RemoteInput.getResultsFromIntent(intent);
            CharSequence value = results == null ? null : results.getCharSequence(NativeAlerts.INPUT);
            String input = value == null ? "" : value.toString();
            if (input.length() > 2000) { NativeAlerts.post(context, alert, "Input is too long. Try again.", true); return; }
            OneTimeWorkRequest request = new OneTimeWorkRequest.Builder(DayLoopActionWorker.class)
                .setConstraints(new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .setInputData(new Data.Builder().putString("alert", alert.toString()).putString("action", action).putString("input", input).build())
                .addTag(NativeAlerts.TAG).build();
            NativeAlerts.post(context, alert, "Waiting to sync your action…", false);
            WorkManager.getInstance(context).enqueueUniqueWork("dayloop-action:" + alert.getInt("id"), ExistingWorkPolicy.KEEP, request);
        } catch (Exception ignored) { /* Invalid or obsolete local notification; never open an activity. */ }
    }
}
