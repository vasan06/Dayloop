package com.dayloop.app;

import android.app.Notification;
import android.app.NotificationManager;
import android.service.notification.StatusBarNotification;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import androidx.core.app.NotificationCompat;
import androidx.core.app.RemoteInput;
import androidx.work.Data;
import androidx.work.ExistingWorkPolicy;
import androidx.work.OneTimeWorkRequest;
import androidx.work.WorkManager;
import org.json.JSONObject;
import java.net.URI;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.TimeUnit;

final class NativeAlerts {
    static final String TAG = "dayloop-native-alerts";
    static final String INPUT = "dayloop_input";
    static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences("dayloop_native_alerts", Context.MODE_PRIVATE);
    }
    static synchronized boolean isOwner(Context context, String owner) {
        return owner != null && !owner.isEmpty() && owner.equals(prefs(context).getString("owner", ""));
    }
    static synchronized void setOwner(Context context, String owner) {
        if (owner == null) owner = "";
        SharedPreferences prefs = prefs(context);
        if (owner.equals(prefs.getString("owner", ""))) return;
        // Clear native work and delivered notifications before activating another workspace.
        WorkManager.getInstance(context).cancelAllWorkByTag(TAG);
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        for (String id : prefs.getStringSet("ids", new HashSet<>())) {
            try { manager.cancel(Integer.parseInt(id)); } catch (Exception ignored) {}
        }
        prefs.edit().clear().putString("owner", owner).commit();
    }
    static void validate(Context context, JSONObject alert) throws Exception {
        int id = alert.getInt("id");
        String kind = alert.getString("kind");
        URI url = new URI(alert.getString("url"));
        if (id <= 0 || !isOwner(context, alert.getString("owner")) ||
            !alert.getString("ticket").matches("[A-Za-z0-9_-]{43}") ||
            !alert.getString("sourceId").matches("[a-fA-F0-9-]{36}") ||
            !(kind.equals("task") || kind.equals("event") || kind.equals("habit")) ||
            !"https".equals(url.getScheme()) || url.getHost() == null || url.getUserInfo() != null ||
            url.getQuery() != null || url.getFragment() != null || !"/api/v1/notifications/native-action".equals(url.getPath())) {
            throw new IllegalArgumentException("Invalid notification capability");
        }
        if (alert.toString().length() > 3500) throw new IllegalArgumentException("Alert too large");
    }
    static synchronized void schedule(Context context, JSONObject alert) throws Exception {
        validate(context, alert);
        int id = alert.getInt("id");
        Set<String> ids = new HashSet<>(prefs(context).getStringSet("ids", new HashSet<>()));
        ids.add(String.valueOf(id));
        prefs(context).edit().putStringSet("ids", ids).apply();
        long delay = Math.max(0L, alert.getLong("when") - System.currentTimeMillis());
        OneTimeWorkRequest work = new OneTimeWorkRequest.Builder(DayLoopNotifyWorker.class)
            .setInitialDelay(delay, TimeUnit.MILLISECONDS).setInputData(new Data.Builder().putString("alert", alert.toString()).build())
            .addTag(TAG).build();
        WorkManager.getInstance(context).enqueueUniqueWork("dayloop-alert:" + id, ExistingWorkPolicy.REPLACE, work);
    }
    static PendingIntent openIntent(Context ctx, JSONObject alert) throws Exception {
        return openIntent(ctx, alert, false);
    }
    static PendingIntent openIntent(Context ctx, JSONObject alert, boolean taskInput) throws Exception {
        String kind=alert.getString("kind"), source=alert.getString("sourceId");
        String path=kind.equals("task")?"/tasks/"+source:kind.equals("habit")?"/habits?highlight="+source:"/calendar?highlight="+source;
        if (taskInput && kind.equals("task")) path += "?notification=input";
        Intent intent=new Intent(ctx,MainActivity.class).setAction(Intent.ACTION_VIEW).setFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP)
            .putExtra("dayloopOpenPath",path).putExtra("dayloopOwner",alert.getString("owner"));
        intent.setData(Uri.parse("dayloop://notification/"+alert.getInt("id")+(taskInput ? "/input" : "")));
        return PendingIntent.getActivity(ctx,alert.getInt("id"),intent,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
    }
    static NotificationCompat.Action action(Context ctx,JSONObject alert,String id,String title,String input) throws Exception {
        Intent intent=new Intent(ctx,DayLoopNotificationReceiver.class).setAction("dayloop.notification."+id)
            .setData(Uri.parse("dayloop://action/"+alert.getInt("id")+"/"+id)).putExtra("alert",alert.toString()).putExtra("action",id);
        int flags=PendingIntent.FLAG_UPDATE_CURRENT|(input!=null?PendingIntent.FLAG_MUTABLE:PendingIntent.FLAG_IMMUTABLE);
        PendingIntent pending=PendingIntent.getBroadcast(ctx,alert.getInt("id"),intent,flags);
        NotificationCompat.Action.Builder builder=new NotificationCompat.Action.Builder(0,title,pending);
        if(input!=null)builder.addRemoteInput(new RemoteInput.Builder(INPUT).setLabel(input).build()).setAllowGeneratedReplies(false);
        return builder.build();
    }
    static synchronized void migrateLegacyTaskCards(Context ctx) {
        SharedPreferences prefs = prefs(ctx);
        if (prefs.getBoolean("task-actions-v2", false)) return;
        NotificationManager manager = ctx.getSystemService(NotificationManager.class);
        Set<String> ids = prefs.getStringSet("ids", new HashSet<>());
        for (StatusBarNotification active : manager.getActiveNotifications()) {
            if (active.getTag() != null || !ids.contains(String.valueOf(active.getId()))) continue;
            Notification banner = active.getNotification();
            String title = String.valueOf(banner.extras.getCharSequence(Notification.EXTRA_TITLE));
            boolean taskTitle = "Task deadline approaching".equals(title) || "Task due now".equals(title) || "Task overdue".equals(title);
            if (taskTitle && banner.actions != null && banner.actions.length == 3 &&
                "Complete".equals(String.valueOf(banner.actions[0].title)) && "Reschedule".equals(String.valueOf(banner.actions[1].title)) &&
                "Clear".equals(String.valueOf(banner.actions[2].title))) manager.cancel(active.getId());
        }
        prefs.edit().putBoolean("task-actions-v2", true).apply();
    }
    static synchronized void post(Context ctx,JSONObject alert,String message,boolean actionable) throws Exception {
        if(!isOwner(ctx,alert.getString("owner")))return;
        NotificationCompat.Builder builder=new NotificationCompat.Builder(ctx,alert.getString("channelId"))
            .setSmallIcon(R.drawable.ic_dayloop_notification).setContentTitle(alert.getString("title")).setContentText(message)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(message)).setContentIntent(openIntent(ctx,alert))
            .setAutoCancel(true).setOnlyAlertOnce(true).setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setPriority(NotificationCompat.PRIORITY_HIGH);
        if(alert.optBoolean("urgent"))builder.setColor(0xffd64747);
        if(actionable){
            String kind=alert.getString("kind");
            if(kind.equals("habit")){
                String measurement=alert.optString("measurement","");
                boolean numeric=measurement.equals("quantity")||measurement.equals("duration");
                boolean note=alert.optBoolean("noteRequired")||measurement.equals("text");
                String input=numeric?(note?"Enter value | note":"Enter numeric value"):(note?"Enter note":null);
                builder.addAction(action(ctx,alert,"complete","Input",input));
                builder.addAction(action(ctx,alert,"skip","Skip","Reason for skipping"));
                builder.addAction(action(ctx,alert,"decline","Decline",null));
                builder.addAction(action(ctx,alert,"snooze","Snooze",null));
            } else if ("task".equals(kind)) {
                builder.addAction(new NotificationCompat.Action.Builder(0, "Input", openIntent(ctx, alert, true)).build());
                builder.addAction(action(ctx, alert, "skip", "Skip", null));
                builder.addAction(action(ctx, alert, "reschedule", "Reschedule", "Delay in minutes"));
            } else {
                builder.addAction(action(ctx,alert,"complete","Done",null));
                builder.addAction(action(ctx,alert,"reschedule","Reschedule","Delay in minutes"));
                builder.addAction(action(ctx,alert,"clear","Clear",null));
            }
        }
        try{ctx.getSystemService(NotificationManager.class).notify(alert.getInt("id"),builder.build());}catch(SecurityException ignored){}
    }
    static synchronized void cancel(Context ctx,JSONObject alert) throws Exception {
        if(isOwner(ctx,alert.getString("owner")))ctx.getSystemService(NotificationManager.class).cancel(alert.getInt("id"));
    }
}
