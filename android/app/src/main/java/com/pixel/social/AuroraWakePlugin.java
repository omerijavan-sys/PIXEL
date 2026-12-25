package com.pixel.social;

import android.Manifest;
import android.content.pm.PackageManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * "Hey Aurora" while PIXEL is open and on screen: an offline keyword spotter (Vosk) that only knows the words
 * "hey aurora" / "aurora". Nothing is recorded or uploaded; it starts only when the person turns it on in Settings.
 */
@CapacitorPlugin(name = "AuroraWake")
public class AuroraWakePlugin extends Plugin {
    private VoskWake wake;

    @PluginMethod
    public void start(PluginCall call) {
        if (getContext().checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) { call.reject("not-allowed"); return; }
        if (wake == null) wake = new VoskWake(getContext(), new VoskWake.Listener() {
            @Override public void onWake() { notifyListeners("wake", new JSObject()); }
            @Override public void onStatus(String t) { JSObject o = new JSObject(); o.put("status", t); notifyListeners("status", o); }
        });
        wake.start(); // safe to repeat: downloads the small model once, then listens
        JSObject r = new JSObject();
        r.put("listening", wake.running());
        r.put("downloading", wake.busy());
        call.resolve(r);
    }

    @PluginMethod
    public void stop(PluginCall call) {
        VoskWake w = wake;
        if (w != null) new Thread(w::stop, "aurora-wake-stop").start(); // stop() waits for the mic to close
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        VoskWake w = wake; wake = null;
        if (w != null) w.destroy();
    }
}
