package com.dayloop.app;
import android.content.Context;
import androidx.annotation.NonNull;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import org.json.JSONObject;

public class DayLoopNotifyWorker extends Worker {
    public DayLoopNotifyWorker(@NonNull Context context, @NonNull WorkerParameters parameters) { super(context, parameters); }
    @NonNull @Override public Result doWork() {
        try {
            JSONObject alert = new JSONObject(getInputData().getString("alert"));
            if (!NativeAlerts.isOwner(getApplicationContext(), alert.getString("owner"))) return Result.success();
            if (System.currentTimeMillis() > alert.getLong("when") + 86400000L) return Result.success();
            NativeAlerts.post(getApplicationContext(), alert, alert.getString("body"), true);
            return Result.success();
        } catch (Exception error) { return Result.failure(); }
    }
}
