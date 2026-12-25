package com.pixel.social;

import android.content.ComponentName;
import android.net.Uri;
import androidx.annotation.NonNull;
import androidx.core.content.ContextCompat;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.session.MediaController;
import androidx.media3.session.SessionToken;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.common.util.concurrent.ListenableFuture;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Executor;
import org.json.JSONObject;

/**
 * The app's side of PixelAudioService (see src/lib/native-audio.ts). It hands the service a list of songs that
 * play directly, and passes the service's state back so the playing bar matches what the phone plays.
 */
@CapacitorPlugin(name = "PixelAudio")
public class PixelAudioPlugin extends Plugin {
    private ListenableFuture<MediaController> future;
    private Executor main;

    @Override
    public void load() {
        main = ContextCompat.getMainExecutor(getContext());
        SessionToken token = new SessionToken(getContext(), new ComponentName(getContext(), PixelAudioService.class));
        future = new MediaController.Builder(getContext(), token).buildAsync();
        whenReady(null, controller -> controller.addListener(new Player.Listener() {
            @Override public void onIsPlayingChanged(boolean isPlaying) { notifyListeners("state", state(controller, false)); }
            @Override public void onMediaItemTransition(MediaItem item, int reason) { notifyListeners("state", state(controller, false)); }
            @Override public void onPlaybackStateChanged(int playbackState) {
                notifyListeners("state", state(controller, playbackState == Player.STATE_ENDED));
            }
            @Override public void onPlayerError(@NonNull PlaybackException error) {
                JSObject e = new JSObject();
                e.put("message", error.getErrorCodeName());
                MediaItem item = controller.getCurrentMediaItem();
                e.put("id", item != null ? item.mediaId : null);
                notifyListeners("error", e);
            }
        }));
    }

    private interface Use { void run(MediaController controller); }

    /** Runs once the service is connected, which takes a moment the first time. */
    private void whenReady(PluginCall call, Use use) {
        future.addListener(() -> {
            try {
                use.run(future.get());
                if (call != null) call.resolve();
            } catch (Exception e) {
                if (call != null) call.reject("PIXEL's player isn't ready: " + e.getMessage());
            }
        }, main);
    }

    private static JSObject state(MediaController c, boolean ended) {
        JSObject s = new JSObject();
        MediaItem item = c.getCurrentMediaItem();
        s.put("playing", c.isPlaying());
        s.put("ended", ended);
        s.put("index", c.getCurrentMediaItemIndex());
        s.put("position", Math.max(0, c.getCurrentPosition()) / 1000.0);
        long length = c.getDuration();
        s.put("duration", length > 0 ? length / 1000.0 : 0);
        if (item != null) {
            s.put("id", item.mediaId);
            s.put("title", item.mediaMetadata.title != null ? item.mediaMetadata.title.toString() : "");
            s.put("artist", item.mediaMetadata.artist != null ? item.mediaMetadata.artist.toString() : "");
            if (item.mediaMetadata.artworkUri != null) s.put("art", item.mediaMetadata.artworkUri.toString());
            if (item.localConfiguration != null) s.put("url", item.localConfiguration.uri.toString());
        } else {
            s.put("id", JSONObject.NULL);
        }
        return s;
    }

    @PluginMethod
    public void setQueue(PluginCall call) {
        JSArray songs = call.getArray("songs");
        int index = call.getInt("index", 0);
        List<MediaItem> items = new ArrayList<>();
        try {
            for (int i = 0; i < songs.length(); i++) {
                JSONObject s = songs.getJSONObject(i);
                String url = s.getString("url");
                // Only web addresses: the service never opens files on the phone.
                if (!url.startsWith("https://")) continue;
                MediaMetadata.Builder meta = new MediaMetadata.Builder()
                        .setTitle(s.optString("title"))
                        .setArtist(s.optString("artist"));
                String art = s.optString("art", "");
                if (art.startsWith("https://")) meta.setArtworkUri(Uri.parse(art));
                items.add(new MediaItem.Builder().setMediaId(s.getString("id")).setUri(url).setMediaMetadata(meta.build()).build());
            }
        } catch (Exception e) {
            call.reject("Bad song list");
            return;
        }
        if (items.isEmpty()) { call.reject("No songs to play"); return; }
        int start = Math.max(0, Math.min(index, items.size() - 1));
        whenReady(call, c -> {
            c.setMediaItems(items, start, 0);
            c.prepare();
            c.play();
        });
    }

    @PluginMethod public void play(PluginCall call) { whenReady(call, MediaController::play); }
    @PluginMethod public void pause(PluginCall call) { whenReady(call, MediaController::pause); }
    @PluginMethod public void stop(PluginCall call) { whenReady(call, c -> { c.stop(); c.clearMediaItems(); }); }

    @PluginMethod
    public void seek(PluginCall call) {
        double seconds = call.getDouble("seconds", 0.0);
        whenReady(call, c -> c.seekTo((long) (seconds * 1000)));
    }

    @PluginMethod
    public void getState(PluginCall call) {
        future.addListener(() -> {
            try {
                MediaController c = future.get();
                call.resolve(state(c, c.getPlaybackState() == Player.STATE_ENDED));
            } catch (Exception e) {
                call.reject("PIXEL's player isn't ready");
            }
        }, main);
    }

    @Override
    protected void handleOnDestroy() {
        if (future != null) MediaController.releaseFuture(future);
    }
}
