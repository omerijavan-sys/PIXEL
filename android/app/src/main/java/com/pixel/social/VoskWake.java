package com.pixel.social;

import android.content.Context;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import org.json.JSONObject;
import org.vosk.LibVosk;
import org.vosk.LogLevel;
import org.vosk.Model;
import org.vosk.Recognizer;

/**
 * Offline "Hey Aurora" detector. It reads the microphone directly (AudioRecord), which never asks Android for audio
 * focus, so music keeps playing. The recogniser only knows the words "hey aurora" / "aurora" (everything else is
 * "unknown"), and quiet audio is skipped entirely, so ordinary sounds and talk never wake her.
 */
final class VoskWake {
    interface Listener { void onWake(); void onStatus(String s); }

    private static final String MODEL_URL = "https://alphacephei.com/vosk/models/vosk-model-small-en-us-0.15.zip";
    private static final String MODEL_DIR = "vosk-model-small-en-us-0.15";
    private static final String GRAMMAR = "[\"hey aurora\", \"hi aurora\", \"ok aurora\", \"okay aurora\", \"aurora\", \"[unk]\"]";
    private static final int RATE = 16000;

    private final Context ctx;
    private final Listener cb;
    private volatile Model model;
    private volatile boolean downloading = false, failed = false, active = false;
    private Thread worker;
    private long retryAt = 0;

    VoskWake(Context c, Listener l) { ctx = c.getApplicationContext(); cb = l; }

    private File modelDir() { return new File(ctx.getFilesDir(), MODEL_DIR); }
    private boolean installed() { return new File(modelDir(), "am/final.mdl").exists(); }
    boolean running() { return active; }
    boolean ready() { return model != null; }

    /** Starts listening (loading or downloading the speech model first if needed). Safe to call repeatedly. */
    synchronized void start() {
        if (active || downloading) return;
        if (model == null) {
            if (installed()) { loadAndRun(); return; }
            if (System.currentTimeMillis() < retryAt) return;
            downloading = true; failed = false;
            new Thread(() -> {
                try { download(); } catch (Exception e) { failed = true; retryAt = System.currentTimeMillis() + 60000; }
                downloading = false;
                if (!failed) { cb.onStatus("Say \"Hey Aurora\""); }
            }, "aurora-model").start();
            return;
        }
        run();
    }

    private void loadAndRun() {
        try {
            LibVosk.setLogLevel(LogLevel.WARNINGS);
            model = new Model(modelDir().getAbsolutePath());
            run();
        } catch (Throwable t) { failed = true; retryAt = System.currentTimeMillis() + 60000; }
    }

    boolean unavailable() { return model == null && !downloading && !installed(); }
    boolean busy() { return downloading; }

    private void download() throws Exception {
        File tmp = new File(ctx.getCacheDir(), "vosk.zip");
        HttpURLConnection c = (HttpURLConnection) new URL(MODEL_URL).openConnection();
        c.setConnectTimeout(15000); c.setReadTimeout(30000);
        long total = c.getContentLengthLong(), got = 0; int lastPct = -1;
        try (InputStream in = new BufferedInputStream(c.getInputStream()); FileOutputStream out = new FileOutputStream(tmp)) {
            byte[] b = new byte[32768]; int n;
            while ((n = in.read(b)) > 0) {
                out.write(b, 0, n); got += n;
                int pct = total > 0 ? (int) (got * 100 / total) : 0;
                if (pct != lastPct && pct % 5 == 0) { lastPct = pct; cb.onStatus("Getting Aurora ready… " + pct + "%"); }
            }
        }
        File root = ctx.getFilesDir(), part = new File(root, MODEL_DIR + ".part");
        deleteAll(part);
        try (ZipInputStream z = new ZipInputStream(new BufferedInputStream(new java.io.FileInputStream(tmp)))) {
            ZipEntry e;
            while ((e = z.getNextEntry()) != null) {
                String name = e.getName();
                int slash = name.indexOf('/');
                String rel = slash >= 0 ? name.substring(slash + 1) : name; // drop the zip's top folder
                if (rel.isEmpty() || rel.contains("..")) continue;
                File f = new File(part, rel);
                if (e.isDirectory()) { f.mkdirs(); continue; }
                f.getParentFile().mkdirs();
                try (FileOutputStream out = new FileOutputStream(f)) { byte[] b = new byte[32768]; int n; while ((n = z.read(b)) > 0) out.write(b, 0, n); }
            }
        }
        tmp.delete();
        deleteAll(modelDir());
        if (!part.renameTo(modelDir())) throw new java.io.IOException("rename");
    }

    private static void deleteAll(File f) {
        File[] k = f.listFiles();
        if (k != null) for (File x : k) deleteAll(x);
        f.delete();
    }

    private void run() {
        if (active || model == null) return;
        active = true;
        worker = new Thread(this::loop, "aurora-vosk");
        worker.start();
    }

    synchronized void stop() {
        active = false;
        Thread t = worker; worker = null;
        if (t != null && t != Thread.currentThread()) { try { t.join(800); } catch (InterruptedException ignored) { } }
    }

    void destroy() {
        stop();
        Model m = model; model = null;
        if (m != null) { try { m.close(); } catch (Throwable ignored) { } }
    }

    private void loop() {
        AudioRecord rec = null; Recognizer rz = null;
        try {
            int min = AudioRecord.getMinBufferSize(RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT);
            rec = new AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, Math.max(min, 8192) * 2);
            if (rec.getState() != AudioRecord.STATE_INITIALIZED) { failed = true; retryAt = System.currentTimeMillis() + 30000; return; }
            rz = new Recognizer(model, RATE, GRAMMAR);
            rz.setWords(true); // word confidences, so a final result must clear SENSITIVITY
            rec.startRecording();
            short[] buf = new short[2048];
            double noise = 300; // running estimate of room noise
            long hang = 0;       // keep feeding the recogniser until this time, so a phrase is never cut
            boolean fed = false;
            while (active) {
                int n = rec.read(buf, 0, buf.length);
                if (n <= 0) { if (n < 0) break; continue; }
                double s = 0; for (int i = 0; i < n; i++) s += (double) buf[i] * buf[i];
                double rms = Math.sqrt(s / n), now = System.currentTimeMillis();
                if (rms < noise * 1.8 || hang == 0) noise = noise * 0.98 + rms * 0.02;
                boolean loud = rms > Math.max(500, noise * 2.2);
                if (loud) hang = (long) now + 1200;
                if (now < hang) {
                    fed = true;
                    boolean fin = rz.acceptWaveForm(buf, n);
                    String j = fin ? rz.getResult() : rz.getPartialResult();
                    if (heard(j)) { active = false; cb.onWake(); return; }
                } else if (fed) {
                    rz.reset(); fed = false; // silence: forget half-heard sounds
                }
            }
        } catch (Throwable t) {
            failed = true; retryAt = System.currentTimeMillis() + 15000;
        } finally {
            active = false;
            if (rec != null) { try { rec.stop(); } catch (Throwable ignored) { } try { rec.release(); } catch (Throwable ignored) { } }
            if (rz != null) { try { rz.close(); } catch (Throwable ignored) { } }
        }
    }

    /** Minimum confidence for a finished phrase. The fast partial path still wakes her the moment "aurora" is heard. */
    private static final double SENSITIVITY = 0.65;

    private static boolean heard(String json) {
        try {
            JSONObject o = new JSONObject(json);
            if (!o.has("text")) return o.optString("partial", "").contains("aurora"); // partial: quick path
            if (!o.getString("text").contains("aurora")) return false;
            org.json.JSONArray w = o.optJSONArray("result");
            if (w == null) return true;
            for (int i = 0; i < w.length(); i++) {
                JSONObject x = w.getJSONObject(i);
                if (x.optString("word").contains("aurora") && x.optDouble("conf", 1.0) >= SENSITIVITY) return true;
            }
            return false;
        } catch (Exception e) { return false; }
    }
}
