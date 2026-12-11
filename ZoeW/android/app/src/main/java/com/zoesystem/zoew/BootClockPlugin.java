package com.zoesystem.zoew;

import android.os.SystemClock;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "ZoeBootClock")
public class BootClockPlugin extends Plugin {

    static long sleptMs() {
        long uptime = SystemClock.uptimeMillis();
        long elapsed = SystemClock.elapsedRealtime();
        return Math.max(0L, elapsed - uptime);
    }

    @PluginMethod
    public void read(PluginCall call) {
        JSObject out = new JSObject();
        out.put("sleptMs", sleptMs());
        call.resolve(out);
    }
}
