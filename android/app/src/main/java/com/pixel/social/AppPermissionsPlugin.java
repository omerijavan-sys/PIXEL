package com.pixel.social;

import android.os.Build;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import java.util.ArrayList;
import java.util.List;

/** Asks Android for the permissions PIXEL needs, in one place, and reports what was granted. */
@CapacitorPlugin(
    name = "AppPermissions",
    permissions = {
        @Permission(alias = "media", strings = { "android.permission.READ_MEDIA_IMAGES", "android.permission.READ_MEDIA_VIDEO" }),
        @Permission(alias = "storage", strings = { "android.permission.READ_EXTERNAL_STORAGE" }),
        @Permission(alias = "notifications", strings = { "android.permission.POST_NOTIFICATIONS" }),
        @Permission(alias = "camera", strings = { "android.permission.CAMERA" }),
        @Permission(alias = "microphone", strings = { "android.permission.RECORD_AUDIO" }),
        @Permission(alias = "location", strings = { "android.permission.ACCESS_COARSE_LOCATION", "android.permission.ACCESS_FINE_LOCATION" })
    }
)
public class AppPermissionsPlugin extends Plugin {

    private List<String> applicable(JSArray wanted) {
        List<String> out = new ArrayList<>();
        try {
            for (int i = 0; i < wanted.length(); i++) {
                String a = wanted.getString(i);
                if (a.equals("media")) { out.add(Build.VERSION.SDK_INT >= 33 ? "media" : "storage"); }
                else if (a.equals("notifications")) { if (Build.VERSION.SDK_INT >= 33) out.add(a); }
                else out.add(a);
            }
        } catch (Exception ignored) {}
        return out;
    }

    private JSObject status(JSArray wanted) {
        JSObject res = new JSObject();
        try {
            for (int i = 0; i < wanted.length(); i++) {
                String a = wanted.getString(i);
                String real = a.equals("media") ? (Build.VERSION.SDK_INT >= 33 ? "media" : "storage") : a;
                boolean na = a.equals("notifications") && Build.VERSION.SDK_INT < 33;
                res.put(a, na || getPermissionState(real) == PermissionState.GRANTED ? "granted" : "denied");
            }
        } catch (Exception ignored) {}
        return res;
    }

    @PluginMethod
    public void check(PluginCall call) {
        JSArray wanted = call.getArray("permissions", new JSArray());
        call.resolve(status(wanted));
    }

    @PluginMethod
    public void request(PluginCall call) {
        JSArray wanted = call.getArray("permissions", new JSArray());
        List<String> aliases = applicable(wanted);
        List<String> missing = new ArrayList<>();
        for (String a : aliases) if (getPermissionState(a) != PermissionState.GRANTED) missing.add(a);
        if (missing.isEmpty()) { call.resolve(status(wanted)); return; }
        requestPermissionForAliases(missing.toArray(new String[0]), call, "afterRequest");
    }

    @com.getcapacitor.annotation.PermissionCallback
    private void afterRequest(PluginCall call) {
        call.resolve(status(call.getArray("permissions", new JSArray())));
    }
}
