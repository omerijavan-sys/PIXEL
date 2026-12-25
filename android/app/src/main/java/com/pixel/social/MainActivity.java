package com.pixel.social;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(AppPermissionsPlugin.class);
        // "Hey Aurora" is only in full PIXEL; Lite is built without it.
        try {
            @SuppressWarnings("unchecked")
            Class<? extends com.getcapacitor.Plugin> wake = (Class<? extends com.getcapacitor.Plugin>) Class.forName("com.pixel.social.AuroraWakePlugin");
            registerPlugin(wake);
        } catch (ClassNotFoundException ignored) { }
        super.onCreate(savedInstanceState);
    }
}
