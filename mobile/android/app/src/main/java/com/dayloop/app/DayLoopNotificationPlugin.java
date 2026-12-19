package com.dayloop.app;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import androidx.work.WorkManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONArray;
import org.json.JSONObject;
import java.util.HashSet;
import java.util.Set;

@CapacitorPlugin(name = "DayLoopNotifications")
public class DayLoopNotificationPlugin extends Plugin {
    @PluginMethod
    public void setOwner(PluginCall call) {
        String owner = call.getString("owner", "");
        NativeAlerts.setOwner(getContext(), owner);
        call.resolve();
    }

    @PluginMethod
    public void clear(PluginCall call) {
        NativeAlerts.setOwner(getContext(), "");
        call.resolve();
    }

    @PluginMethod
    public void replace(PluginCall call) {
        try {
            Context ctx = getContext();
            JSONArray items = call.getArray("items");
            if (items == null || items.length() > 50) throw new IllegalArgumentException("Invalid alert batch");
            synchronized (NativeAlerts.class) {
                SharedPreferences prefs = NativeAlerts.prefs(ctx);
                Set<String> previous = new HashSet<>(prefs.getStringSet("pending", new HashSet<>()));
                Set<String> next = new HashSet<>();
                for (int i = 0; i < items.length(); i++) {
                    JSONObject alert = items.getJSONObject(i);
                    NativeAlerts.validate(ctx, alert);
                    String id = String.valueOf(alert.getInt("id"));
                    next.add(id);
                    String fingerprint = Integer.toHexString(alert.toString().hashCode());
                    if (!fingerprint.equals(prefs.getString("scheduled:" + id, ""))) {
                        NativeAlerts.schedule(ctx, alert);
                        prefs.edit().putString("scheduled:" + id, fingerprint).apply();
                    }
                }
                for (String id : previous) if (!next.contains(id)) {
                    WorkManager.getInstance(ctx).cancelUniqueWork("dayloop-alert:" + id);
                    prefs.edit().remove("scheduled:" + id).apply();
                }
                prefs.edit().putStringSet("pending", next).apply();
            }
            call.resolve();
        } catch (Exception e) { call.reject("Could not schedule actionable reminders."); }
    }

    @PluginMethod
    public void show(PluginCall call) {
        try {
            JSONObject alert = call.getObject("alert");
            NativeAlerts.validate(getContext(), alert);
            NativeAlerts.schedule(getContext(), alert);
            call.resolve();
        } catch (Exception e) { call.reject("Could not schedule actionable reminder."); }
    }

    @PluginMethod
    public void consumeOpenPath(PluginCall call) {
        JSObject response = new JSObject();
        Intent intent = getActivity().getIntent();
        if (intent != null) {
            String path = intent.getStringExtra("dayloopOpenPath");
            String owner = intent.getStringExtra("dayloopOwner");
            intent.removeExtra("dayloopOpenPath");
            intent.removeExtra("dayloopOwner");
            if (owner != null && NativeAlerts.isOwner(getContext(), owner) && path != null &&
                (path.matches("/tasks/[a-fA-F0-9-]{36}(?:\\?notification=input)?") || path.matches("/(habits|calendar)\\?highlight=[a-fA-F0-9-]{36}"))) {
                response.put("path", path);
            }
        }
        call.resolve(response);
    }
}
