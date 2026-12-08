package app.ariosifi;

import app.ariosifi.audio.AudioEngine;
import app.ariosifi.audio.PlaybackService;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONObject;

/** Capacitor bridge for the native engine; mirrors web/src/audio/native.ts and the iOS plugin. */
@CapacitorPlugin(name = "AriosifiAudio")
public class AriosifiAudioPlugin extends Plugin {
    private AudioEngine engine;

    @Override
    public void load() {
        engine = AudioEngine.get(getContext());
        engine.setListener(new AudioEngine.Listener() {
            @Override public void onTrackChange(AudioEngine.Track t) {
                JSObject o = new JSObject();
                o.put("trackId", t == null ? JSONObject.NULL : t.id);
                notifyListeners("trackChange", o);
                PlaybackService.update(getContext());
            }
            @Override public void onNeedUpcoming(int remaining) {
                JSObject o = new JSObject();
                o.put("remaining", remaining);
                notifyListeners("needUpcoming", o);
            }
            @Override public void onStatus(String msg, String kind) {
                JSObject o = new JSObject();
                o.put("msg", msg);
                o.put("kind", kind);
                notifyListeners("status", o);
            }
            @Override public void onPlayState(boolean playing) { PlaybackService.update(getContext()); }
        });
    }

    private static AudioEngine.Track track(JSONObject o) {
        if (o == null) return null;
        return new AudioEngine.Track(o.optString("id"), o.optString("title"), o.optString("station"),
                o.optString("url"), o.optDouble("durationSec", 0));
    }

    private static AudioEngine.Ambient ambient(JSONObject o) {
        if (o == null) return null;
        return new AudioEngine.Ambient(o.optString("id"), o.optString("title"), o.optString("kind"), o.optString("url", null),
                o.optDouble("loopStart", 0), o.optDouble("loopEnd", 0), o.optString("color", "brown"));
    }

    @PluginMethod public void resume(PluginCall call) { engine.resume(call.getDouble("masterPos", 0.9)); call.resolve(); }
    @PluginMethod public void pause(PluginCall call) { engine.pause(); call.resolve(); }

    @PluginMethod public void transitionTo(PluginCall call) {
        AudioEngine.Track t = track(call.getObject("track"));
        if (t == null || t.url.isEmpty()) { call.reject("track with id and absolute url required"); return; }
        Double fade = call.getDouble("fadeSec");
        engine.transitionTo(t, fade != null ? fade : engine.crossfadeSec, r -> {
            JSObject o = new JSObject();
            o.put("result", r);
            call.resolve(o);
        });
    }

    @PluginMethod public void setUpcoming(PluginCall call) {
        List<AudioEngine.Track> list = new ArrayList<>();
        JSArray a = call.getArray("tracks", new JSArray());
        for (int i = 0; i < a.length(); i++) list.add(track(a.optJSONObject(i)));
        engine.setUpcoming(list);
        call.resolve();
    }

    @PluginMethod public void skip(PluginCall call) { engine.skip(); call.resolve(); }
    @PluginMethod public void stopMusic(PluginCall call) { engine.stopMusic(); call.resolve(); }

    @PluginMethod public void setLayer(PluginCall call) {
        AudioEngine.Ambient a = ambient(call.getObject("asset"));
        Integer slot = call.getInt("slot");
        if (a == null || slot == null) { call.reject("slot and asset required"); return; }
        engine.setLayer(slot, a, call.getDouble("gainPos", 0.5), ok -> {
            JSObject o = new JSObject();
            o.put("ok", ok);
            call.resolve(o);
        });
    }

    @PluginMethod public void clearLayer(PluginCall call) { engine.clearLayer(call.getInt("slot", 0)); call.resolve(); }
    @PluginMethod public void setLayerGain(PluginCall call) { engine.setLayerGain(call.getInt("slot", 0), call.getDouble("pos", 0.5)); call.resolve(); }
    @PluginMethod public void setLayerMute(PluginCall call) { engine.setLayerMute(call.getInt("slot", 0), call.getBoolean("muted", false)); call.resolve(); }
    @PluginMethod public void setMaster(PluginCall call) { engine.setMaster(call.getDouble("pos", 0.9)); call.resolve(); }
    @PluginMethod public void setMusicVolume(PluginCall call) { engine.setMusicVolume(call.getDouble("pos", 0.85)); call.resolve(); }
    @PluginMethod public void setAmbientVolume(PluginCall call) { engine.setAmbientVolume(call.getDouble("pos", 0.75)); call.resolve(); }
    @PluginMethod public void setMode(PluginCall call) { engine.setMode(call.getString("mode", "fusion")); call.resolve(); }
    @PluginMethod public void setTier(PluginCall call) { engine.setTier(call.getString("tier", "free")); call.resolve(); }

    @PluginMethod public void snapshot(PluginCall call) {
        try { call.resolve(JSObject.fromJSONObject(engine.snapshot())); }
        catch (Exception e) { call.reject(e.getMessage()); }
    }
}
