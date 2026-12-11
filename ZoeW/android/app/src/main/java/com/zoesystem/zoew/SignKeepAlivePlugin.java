package com.zoesystem.zoew;

import android.content.Context;
import android.content.Intent;
import android.os.Handler;
import android.os.Looper;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "ZoeSignKeepAlive")
public class SignKeepAlivePlugin extends Plugin {
    private final Handler handler = new Handler(Looper.getMainLooper());
    private boolean pending;
    private boolean background;
    private boolean started;

    @PluginMethod
    public void hold(PluginCall call) {
        final boolean wanted = Boolean.TRUE.equals(call.getBoolean("pending", false));
        handler.post(() -> {
            pending = wanted;
            if (!pending) stop();
            else if (background) start();
            JSObject out = new JSObject();
            out.put("held", started);
            call.resolve(out);
        });
    }

    @Override
    protected void handleOnPause() {
        background = true;
        if (pending) start();
    }

    @Override
    protected void handleOnResume() {
        background = false;
        stop();
    }

    @Override
    protected void handleOnDestroy() {
        pending = false;
        stop();
    }

    private void start() {
        if (started) return;
        Context context = getContext();
        if (context == null) return;
        SignKeepAliveService.wanted = true;
        try {
            ContextCompat.startForegroundService(context, new Intent(context, SignKeepAliveService.class));
            started = true;
        } catch (RuntimeException ignored) {
            SignKeepAliveService.wanted = false;
        }
    }

    private void stop() {
        if (!started) return;
        started = false;
        SignKeepAliveService.wanted = false;
        if (!SignKeepAliveService.foreground) return;
        Context context = getContext();
        if (context == null) return;
        try {
            context.stopService(new Intent(context, SignKeepAliveService.class));
        } catch (RuntimeException ignored) {
        }
    }
}
