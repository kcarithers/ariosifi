package app.ariosifi.audio;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.os.Handler;
import android.os.Looper;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Ariosifi native audio engine for Android (docs/native-audio-contract.md).
 *
 * One AudioTrack (48 kHz stereo float) fed by a render thread that mixes:
 *   2 music voices (streaming decoders, sample-accurate equal-power crossfades)
 *   4 ambient slots (seam-healed decoded loops or procedural noise), each user gain × mute gain
 * through music/ambient buses, mode gains, master and a peak limiter.
 * Ownership of each gain stage matches the web engine, so a music transition can never restart or
 * re-level an ambient layer, and layer changes never touch music.
 */
public final class AudioEngine {
    public static final class Track {
        public final String id, title, station, url;
        public final double durationSec;
        public Track(String id, String title, String station, String url, double durationSec) {
            this.id = id; this.title = title; this.station = station; this.url = url; this.durationSec = durationSec;
        }
    }

    public static final class Ambient {
        public final String id, title, kind, url, color;
        public final double loopStart, loopEnd;
        public Ambient(String id, String title, String kind, String url, double loopStart, double loopEnd, String color) {
            this.id = id; this.title = title; this.kind = kind; this.url = url;
            this.loopStart = loopStart; this.loopEnd = loopEnd; this.color = color;
        }
    }

    public interface Listener {
        void onTrackChange(Track t);
        void onNeedUpcoming(int remaining);
        void onStatus(String msg, String kind);
        void onPlayState(boolean playing);
    }

    private static final class Voice { MusicSource src; Track track; final Gain gain = new Gain(0); }

    private static final class Layer {
        Ambient asset; Source src; final Gain user = new Gain(0); Gain mute;
        double gainPos; boolean muted; int startCount;
    }

    public static final int MAX_LAYERS = 4;
    private static final int BLOCK = 512;
    private static AudioEngine instance;

    public static synchronized AudioEngine get(Context c) {
        if (instance == null) instance = new AudioEngine(c.getApplicationContext());
        return instance;
    }

    private final Context ctx;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService io = Executors.newFixedThreadPool(2);
    private final Object lock = new Object();
    private final Voice[] voices = { new Voice(), new Voice() };
    private final Layer[] layers = new Layer[MAX_LAYERS];
    private final List<Layer> retiring = new ArrayList<>();
    private final Map<String, float[]> decoded = new HashMap<>();
    private final Gain master = new Gain(0), musicBus = new Gain(Gain.fromSlider(0.85)), ambientBus = new Gain(Gain.fromSlider(0.75));
    private final Gain modeMusic = new Gain(1), modeAmbient = new Gain(1);
    private int active = 0;
    private float limEnv = 0;

    private AudioTrack track;
    private Thread renderThread;
    private volatile boolean userPaused = true;
    private boolean wasPlayingBeforeFocusLoss = false;
    private double masterPos = 0.9;
    private String mode = "fusion", tier = "free";
    private volatile boolean transitioning = false;
    private Track queuedTrack; private double queuedFade;
    private int transitions = 0, failedLoads = 0;
    public double crossfadeSec = 1.5, skipFadeSec = 0.8;
    private final List<Track> upcoming = new ArrayList<>();
    private Listener listener;

    private final AudioManager am;
    private AudioFocusRequest focusRequest;

    private AudioEngine(Context c) {
        ctx = c;
        am = (AudioManager) c.getSystemService(Context.AUDIO_SERVICE);
        // Headphones unplugged or Bluetooth dropped: pause instead of playing from the speaker.
        c.registerReceiver(new BroadcastReceiver() {
            @Override public void onReceive(Context context, Intent intent) {
                if (AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(intent.getAction()) && !userPaused) pause();
            }
        }, new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY));
    }

    public void setListener(Listener l) { listener = l; }
    public boolean isPlaying() { return !userPaused; }
    public Track current() { return voices[active].track; }
    public int layerCap() { return "plus".equals(tier) ? 4 : 1; }

    // ---------- output ----------

    private void ensureOutput() {
        if (track != null) return;
        AudioAttributes attrs = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build();
        AudioFormat fmt = new AudioFormat.Builder().setSampleRate(PcmDecoder.RATE)
                .setEncoding(AudioFormat.ENCODING_PCM_FLOAT).setChannelMask(AudioFormat.CHANNEL_OUT_STEREO).build();
        int min = AudioTrack.getMinBufferSize(PcmDecoder.RATE, AudioFormat.CHANNEL_OUT_STEREO, AudioFormat.ENCODING_PCM_FLOAT);
        track = new AudioTrack.Builder().setAudioAttributes(attrs).setAudioFormat(fmt)
                .setBufferSizeInBytes(Math.max(min, BLOCK * 8 * 8)) // ~85 ms: playback latency, not interactive
                .setTransferMode(AudioTrack.MODE_STREAM).build();
        renderThread = new Thread(this::renderLoop, "ariosifi-render");
        renderThread.setPriority(Thread.MAX_PRIORITY);
        renderThread.start();
    }

    private void renderLoop() {
        android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_URGENT_AUDIO);
        float[] out = new float[BLOCK * 2], mus = new float[BLOCK * 2], amb = new float[BLOCK * 2], tmp = new float[BLOCK * 2];
        final float thresh = 0.89f; // about -1 dBFS
        final float rel = (float) Math.exp(-1.0 / (0.25 * PcmDecoder.RATE));
        while (true) {
            synchronized (lock) {
                while (userPaused && !master.moving()) {
                    try { lock.wait(); } catch (InterruptedException e) { return; }
                }
                java.util.Arrays.fill(mus, 0);
                java.util.Arrays.fill(amb, 0);
                for (Voice v : voices) {
                    if (v.src == null) continue;
                    v.src.render(tmp, BLOCK);
                    for (int i = 0; i < BLOCK; i++) {
                        float g = v.gain.next();
                        mus[i * 2] += tmp[i * 2] * g;
                        mus[i * 2 + 1] += tmp[i * 2 + 1] * g;
                    }
                }
                for (int s = 0; s < MAX_LAYERS + retiring.size(); s++) {
                    Layer l = s < MAX_LAYERS ? layers[s] : retiring.get(s - MAX_LAYERS);
                    if (l == null || l.src == null) continue;
                    l.src.render(tmp, BLOCK);
                    for (int i = 0; i < BLOCK; i++) {
                        float g = l.user.next() * l.mute.next();
                        amb[i * 2] += tmp[i * 2] * g;
                        amb[i * 2 + 1] += tmp[i * 2 + 1] * g;
                    }
                }
                retiring.removeIf(l -> !l.user.moving() && l.user.value() == 0f);
                for (int i = 0; i < BLOCK; i++) {
                    float gm = musicBus.next() * modeMusic.next(), ga = ambientBus.next() * modeAmbient.next(), gM = master.next();
                    for (int c = 0; c < 2; c++) {
                        float x = (mus[i * 2 + c] * gm + amb[i * 2 + c] * ga) * gM;
                        float a = Math.abs(x);
                        limEnv = a > limEnv ? a : limEnv * rel + a * (1 - rel);
                        out[i * 2 + c] = limEnv > thresh ? x * (thresh / limEnv) : x;
                    }
                }
            }
            if (track.write(out, 0, out.length, AudioTrack.WRITE_BLOCKING) < 0) return;
            checkAutoAdvance();
        }
    }

    private long lastAdvancePost = 0;

    private void checkAutoAdvance() {
        Voice v = voices[active];
        if (transitioning || userPaused || v.src == null) return;
        long now = System.currentTimeMillis();
        if (now - lastAdvancePost < 2000) return;
        double dur = v.src.durationSec > 0 ? v.src.durationSec : (v.track != null ? v.track.durationSec : 0);
        boolean nearEnd = dur > 0 && dur - v.src.positionSec() <= crossfadeSec + 0.3;
        if (nearEnd || v.src.finished()) {
            lastAdvancePost = now;
            main.post(() -> {
                if (transitioning) return;
                Track next = nextFromQueue();
                if (next != null) transitionTo(next, crossfadeSec, null);
                else if (listener != null) listener.onNeedUpcoming(0);
            });
        }
    }

    // ---------- focus ----------

    private final AudioManager.OnAudioFocusChangeListener focusListener = change -> {
        switch (change) {
            case AudioManager.AUDIOFOCUS_LOSS:
                pause();
                break;
            case AudioManager.AUDIOFOCUS_LOSS_TRANSIENT:
                wasPlayingBeforeFocusLoss = !userPaused;
                pause();
                break;
            case AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK:
                master.go(Gain.fromSlider(masterPos) * 0.3f, 0.3);
                break;
            case AudioManager.AUDIOFOCUS_GAIN:
                if (wasPlayingBeforeFocusLoss) { wasPlayingBeforeFocusLoss = false; resume(masterPos); }
                else if (!userPaused) master.go(Gain.fromSlider(masterPos), 0.3);
                break;
        }
    };

    private boolean requestFocus() {
        if (focusRequest == null) {
            focusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                    .setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA)
                            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build())
                    .setOnAudioFocusChangeListener(focusListener, main).setWillPauseWhenDucked(false).build();
        }
        return am.requestAudioFocus(focusRequest) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
    }

    // ---------- transport ----------

    public void resume(double masterPos) {
        this.masterPos = masterPos;
        if (!requestFocus()) { status("Another app is using audio right now.", "warn"); return; }
        ensureOutput();
        synchronized (lock) {
            userPaused = false;
            master.go(Gain.fromSlider(masterPos), 0.25);
            lock.notifyAll();
        }
        track.play();
        if (listener != null) listener.onPlayState(true);
    }

    public void pause() {
        synchronized (lock) {
            userPaused = true;
            master.go(0, 0.15);
            lock.notifyAll();
        }
        main.postDelayed(() -> { if (userPaused && track != null) track.pause(); }, 220);
        if (listener != null) listener.onPlayState(false);
    }

    // ---------- music ----------

    public void setUpcoming(List<Track> list) {
        synchronized (upcoming) { upcoming.clear(); upcoming.addAll(list); }
    }

    private Track nextFromQueue() {
        Track cur = current();
        synchronized (upcoming) {
            for (Track t : upcoming) if (cur == null || !t.id.equals(cur.id)) return t;
        }
        return null;
    }

    public void skip() {
        Track next = nextFromQueue();
        if (next != null) transitionTo(next, skipFadeSec, null);
        else if (listener != null) listener.onNeedUpcoming(0);
    }

    public interface Result { void done(String result); }

    /** Crossfade to `t`. One transition at a time; a newer request replaces a queued one. Call on main. */
    public void transitionTo(Track t, double fade, Result cb) {
        if (transitioning) {
            queuedTrack = t; queuedFade = fade;
            if (cb != null) cb.done("queued");
            return;
        }
        transitioning = true;
        io.execute(() -> {
            MusicSource src = null;
            try {
                src = new MusicSource(cached(t.url).getPath());
                if (!src.awaitReady(1.0, 10000)) throw new Exception("load timeout");
            } catch (Exception e) {
                if (src != null) src.close();
                main.post(() -> {
                    failedLoads++;
                    transitioning = false;
                    status("Couldn't load \"" + t.title + "\". Still playing what you had.", "warn");
                    if (cb != null) cb.done("failed");
                    runQueued();
                });
                return;
            }
            final MusicSource ready = src;
            main.post(() -> startCrossfade(t, ready, fade, cb));
        });
    }

    private void startCrossfade(Track t, MusicSource src, double fade, Result cb) {
        final int outIdx = active, inIdx = 1 - active;
        final boolean hasOut;
        final double f;
        synchronized (lock) {
            Voice in = voices[inIdx], out = voices[outIdx];
            if (in.src != null) in.src.close();
            in.src = src; in.track = t;
            hasOut = out.src != null;
            f = hasOut ? fade : Math.min(fade, 1.0);
            in.gain.go(0, 0.001);
            in.gain.go(1, f, 1);
            if (hasOut) out.gain.go(0, f, 2);
            active = inIdx;
        }
        transitions++;
        synchronized (upcoming) {
            for (int i = 0; i < upcoming.size(); i++) if (upcoming.get(i).id.equals(t.id)) { upcoming.subList(0, i + 1).clear(); break; }
            if (upcoming.size() < 3 && listener != null) listener.onNeedUpcoming(upcoming.size());
        }
        if (listener != null) listener.onTrackChange(t);
        main.postDelayed(() -> {
            if (hasOut) synchronized (lock) {
                Voice out = voices[outIdx];
                if (out.src != null && outIdx != active) { out.src.close(); out.src = null; out.track = null; }
            }
            transitioning = false;
            if (cb != null) cb.done("done");
            runQueued();
        }, (long) (f * 1000) + 60);
    }

    private void runQueued() {
        Track q = queuedTrack;
        queuedTrack = null;
        if (q != null) transitionTo(q, queuedFade, null);
    }

    public void stopMusic() {
        synchronized (lock) { for (Voice v : voices) v.gain.go(0, 0.6); }
        main.postDelayed(() -> {
            synchronized (lock) { for (Voice v : voices) { if (v.src != null) v.src.close(); v.src = null; v.track = null; } }
        }, 700);
        if (listener != null) listener.onTrackChange(null);
    }

    // ---------- ambient ----------

    public interface Ok { void done(boolean ok); }

    public void setLayer(int slot, Ambient a, double gainPos, Ok cb) {
        if (slot >= layerCap()) {
            status("Your plan includes " + layerCap() + " background layer" + (layerCap() > 1 ? "s" : "") + ".", "info");
            cb.done(false);
            return;
        }
        io.execute(() -> {
            Source src;
            try {
                if ("procedural".equals(a.kind)) src = new NoiseSource(a.color);
                else {
                    float[] all;
                    synchronized (decoded) { all = decoded.get(a.id); }
                    if (all == null) {
                        all = PcmDecoder.decodeAll(cached(a.url).getPath());
                        synchronized (decoded) { decoded.put(a.id, all); }
                    }
                    src = new LoopSource(all.clone(), a.loopStart, a.loopEnd);
                }
            } catch (Exception e) {
                main.post(() -> { status("Couldn't load " + a.title + ". Other sounds keep playing.", "warn"); cb.done(false); });
                return;
            }
            final Source s = src;
            main.post(() -> {
                synchronized (lock) {
                    Layer prev = layers[slot];
                    Layer l = new Layer();
                    l.asset = a; l.src = s; l.gainPos = gainPos;
                    l.muted = prev != null && prev.muted;
                    l.startCount = (prev == null ? 0 : prev.startCount) + 1;
                    l.mute = new Gain(l.muted || slot >= layerCap() ? 0 : 1);
                    l.user.go(Gain.fromSlider(gainPos), 1.5);
                    layers[slot] = l;
                    if (prev != null) { prev.user.go(0, 1.2); retiring.add(prev); }
                }
                cb.done(true);
            });
        });
    }

    public void clearLayer(int slot) {
        synchronized (lock) {
            Layer l = layers[slot];
            if (l == null) return;
            layers[slot] = null;
            l.user.go(0, 1.2);
            retiring.add(l);
        }
    }

    public void setLayerGain(int slot, double pos) {
        synchronized (lock) { Layer l = layers[slot]; if (l != null) { l.gainPos = pos; l.user.go(Gain.fromSlider(pos), 0.08); } }
    }

    public void setLayerMute(int slot, boolean muted) {
        synchronized (lock) { Layer l = layers[slot]; if (l != null) { l.muted = muted; l.mute.go(muted || slot >= layerCap() ? 0 : 1, 0.12); } }
    }

    // ---------- mixer, mode, tier ----------

    public void setMaster(double pos) { masterPos = pos; if (!userPaused) master.go(Gain.fromSlider(pos), 0.08); }
    public void setMusicVolume(double pos) { musicBus.go(Gain.fromSlider(pos), 0.08); }
    public void setAmbientVolume(double pos) { ambientBus.go(Gain.fromSlider(pos), 0.08); }

    public void setMode(String m) {
        mode = m;
        modeMusic.go("soundscapes".equals(m) ? 0 : 1, 0.8);
        modeAmbient.go("music".equals(m) ? 0 : 1, 0.8);
    }

    public void setTier(String t) {
        tier = t;
        synchronized (lock) {
            for (int i = 0; i < MAX_LAYERS; i++) {
                Layer l = layers[i];
                if (l != null) l.mute.go(l.muted || i >= layerCap() ? 0 : 1, 0.6);
            }
        }
    }

    // ---------- media cache ----------

    private File cached(String url) throws Exception {
        File dir = new File(ctx.getCacheDir(), "media");
        dir.mkdirs();
        File f = new File(dir, url.replaceAll("[^A-Za-z0-9._-]", "_"));
        if (f.exists() && f.length() > 0) return f;
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(10000);
        c.setReadTimeout(20000);
        if (c.getResponseCode() / 100 != 2) throw new Exception("HTTP " + c.getResponseCode());
        File tmp = new File(dir, f.getName() + ".part");
        try (InputStream in = c.getInputStream(); OutputStream out = new FileOutputStream(tmp)) {
            byte[] b = new byte[65536];
            int n;
            while ((n = in.read(b)) > 0) out.write(b, 0, n);
        }
        if (!tmp.renameTo(f)) throw new Exception("cache write failed");
        return f;
    }

    private void status(String msg, String kind) {
        if (listener != null) main.post(() -> listener.onStatus(msg, kind));
    }

    // ---------- inspection ----------

    public JSONObject snapshot() {
        JSONObject o = new JSONObject();
        try {
            synchronized (lock) {
                o.put("contextState", userPaused ? "suspended" : "running");
                o.put("mode", mode);
                o.put("tier", tier);
                o.put("transitioning", transitioning);
                o.put("transitions", transitions);
                o.put("failedLoads", failedLoads);
                int stalls = 0;
                JSONArray music = new JSONArray();
                for (Voice v : voices) {
                    JSONObject m = new JSONObject();
                    m.put("id", v.track == null ? JSONObject.NULL : v.track.id);
                    m.put("time", v.src == null ? 0 : v.src.positionSec());
                    m.put("gain", v.gain.value());
                    m.put("paused", userPaused);
                    if (v.src != null) stalls += v.src.stalls;
                    music.put(m);
                }
                o.put("stalls", stalls);
                o.put("music", music);
                o.put("activeVoice", active);
                JSONArray ls = new JSONArray();
                for (int i = 0; i < MAX_LAYERS; i++) {
                    Layer l = layers[i];
                    if (l == null) { ls.put(JSONObject.NULL); continue; }
                    JSONObject j = new JSONObject();
                    j.put("id", l.asset.id);
                    double ph = l.src instanceof LoopSource ? ((LoopSource) l.src).playhead()
                            : ((NoiseSource) l.src).rendered / (double) PcmDecoder.RATE;
                    j.put("playhead", ph);
                    j.put("startCount", l.startCount);
                    j.put("gainPos", l.gainPos);
                    j.put("muted", l.muted);
                    j.put("suspendedByTier", i >= layerCap());
                    ls.put(j);
                }
                o.put("layers", ls);
            }
        } catch (Exception ignored) { }
        return o;
    }
}
