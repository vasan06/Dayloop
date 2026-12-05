package com.dayloop.app;
import android.content.Context;
import androidx.annotation.NonNull;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.URL;
import javax.net.ssl.HttpsURLConnection;
import java.nio.charset.StandardCharsets;

public class DayLoopActionWorker extends Worker {
    public DayLoopActionWorker(@NonNull Context context,@NonNull WorkerParameters parameters){super(context,parameters);}
    private static String body(InputStream stream)throws Exception{
        if(stream==null)return "";
        try(InputStream in=stream;ByteArrayOutputStream out=new ByteArrayOutputStream()){
            byte[] buffer=new byte[4096];int n;
            while((n=in.read(buffer))!=-1){if(out.size()+n>32768)throw new IllegalStateException("Oversized response");out.write(buffer,0,n);}
            return new String(out.toByteArray(),StandardCharsets.UTF_8);
        }
    }
    @NonNull @Override public Result doWork(){
        Context ctx=getApplicationContext();
        JSONObject alert=null;HttpsURLConnection conn=null;
        try{
            alert=new JSONObject(getInputData().getString("alert"));
            if(!NativeAlerts.isOwner(ctx,alert.getString("owner")))return Result.success();
            NativeAlerts.validate(ctx,alert);
            if(System.currentTimeMillis()>alert.getLong("when")+86400000L){NativeAlerts.post(ctx,alert,"This reminder has expired. Open DayLoop to check it.",false);return Result.failure();}
            JSONObject payload=new JSONObject().put("ticket",alert.getString("ticket")).put("action",getInputData().getString("action")).put("input",getInputData().getString("input"));
            conn=(HttpsURLConnection)new URL(alert.getString("url")).openConnection();
            conn.setInstanceFollowRedirects(false);conn.setConnectTimeout(10000);conn.setReadTimeout(10000);
            conn.setRequestMethod("POST");conn.setDoOutput(true);conn.setRequestProperty("Content-Type","application/json");
            try(java.io.OutputStream out=conn.getOutputStream()){out.write(payload.toString().getBytes(StandardCharsets.UTF_8));}
            int status=conn.getResponseCode();
            if(status>=200&&status<300){
                JSONObject response=new JSONObject(body(conn.getInputStream()));
                if(!response.optBoolean("saved"))throw new IllegalStateException("Unconfirmed action");
                NativeAlerts.cancel(ctx,alert);
                long next=response.optLong("scheduled_at_ms",0);
                if(next>System.currentTimeMillis()&&response.has("ticket")){
                    alert.put("when",next).put("ticket",response.getString("ticket"));
                    NativeAlerts.schedule(ctx,alert);
                }
                return Result.success();
            }
            if(status==422){
                JSONObject response=new JSONObject(body(conn.getErrorStream()));
                String message=response.optString("detail","Check your input and try again.");
                NativeAlerts.post(ctx,alert,message.length()<=200?message:"Check your input and try again.",true);
                return Result.failure();
            }
            if(status==429||status>=500)throw new java.io.IOException("Temporary API failure");
            NativeAlerts.post(ctx,alert,"This reminder changed or expired. Open DayLoop to check it.",false);
            return Result.failure();
        }catch(Exception error){
            if(getRunAttemptCount()<5)return Result.retry();
            try{if(alert!=null)NativeAlerts.post(ctx,alert,"Could not sync your action. Open DayLoop to retry.",false);}catch(Exception ignored){}
            return Result.failure();
        }finally{if(conn!=null)conn.disconnect();}
    }
}
