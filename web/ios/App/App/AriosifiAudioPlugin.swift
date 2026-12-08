// Capacitor bridge for the native engine. Command and event names follow docs/native-audio-contract.md
// and web/src/audio/native.ts.

import Capacitor
import Foundation

@objc(AriosifiAudioPlugin)
public class AriosifiAudioPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "AriosifiAudioPlugin"
    public let jsName = "AriosifiAudio"
    public let pluginMethods: [CAPPluginMethod] = [
        "resume", "pause", "transitionTo", "setUpcoming", "skip", "stopMusic",
        "setLayer", "clearLayer", "setLayerGain", "setLayerMute",
        "setMaster", "setMusicVolume", "setAmbientVolume", "setMode", "setTier", "snapshot",
    ].map { CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise) }

    private lazy var engine: AriosifiAudioEngine = {
        let e = AriosifiAudioEngine()
        e.onTrackChange = { [weak self] t in self?.notifyListeners("trackChange", data: ["trackId": (t?.id as Any?) ?? NSNull()]) }
        e.onNeedUpcoming = { [weak self] n in self?.notifyListeners("needUpcoming", data: ["remaining": n]) }
        e.onStatus = { [weak self] msg, kind in self?.notifyListeners("status", data: ["msg": msg, "kind": kind]) }
        e.onEvent = { [weak self] name, data in self?.notifyListeners(name, data: data) }
        return e
    }()

    private func track(_ o: JSObject?) -> NativeTrack? {
        guard let o, let id = o["id"] as? String, let s = o["url"] as? String, let url = URL(string: s) else { return nil }
        return NativeTrack(id: id, title: o["title"] as? String ?? id, station: o["station"] as? String ?? "",
                           url: url, durationSec: (o["durationSec"] as? NSNumber)?.doubleValue ?? 0)
    }

    private func ambient(_ o: JSObject?) -> NativeAmbient? {
        guard let o, let id = o["id"] as? String, let kind = o["kind"] as? String else { return nil }
        let title = o["title"] as? String ?? id
        if kind == "procedural" { return .procedural(id: id, title: title, color: o["color"] as? String ?? "brown") }
        guard let s = o["url"] as? String, let url = URL(string: s),
              let ls = (o["loopStart"] as? NSNumber)?.doubleValue, let le = (o["loopEnd"] as? NSNumber)?.doubleValue else { return nil }
        return .loop(id: id, title: title, url: url, loopStart: ls, loopEnd: le)
    }

    @objc func resume(_ call: CAPPluginCall) {
        DispatchQueue.main.async { self.engine.resume(masterPos: call.getDouble("masterPos") ?? 0.9); call.resolve() }
    }
    @objc func pause(_ call: CAPPluginCall) { DispatchQueue.main.async { self.engine.pause(); call.resolve() } }

    @objc func transitionTo(_ call: CAPPluginCall) {
        guard let t = track(call.getObject("track")) else { return call.reject("track with id and absolute url required") }
        let fade = call.getDouble("fadeSec")
        Task { @MainActor in
            let r = await self.engine.transitionTo(t, fade: fade)
            call.resolve(["result": r])
        }
    }

    @objc func setUpcoming(_ call: CAPPluginCall) {
        let list = (call.getArray("tracks") as? [JSObject] ?? []).compactMap { track($0) }
        DispatchQueue.main.async { self.engine.upcoming = list; call.resolve() }
    }

    @objc func skip(_ call: CAPPluginCall) { DispatchQueue.main.async { self.engine.skip(); call.resolve() } }
    @objc func stopMusic(_ call: CAPPluginCall) { DispatchQueue.main.async { self.engine.stopMusic(); call.resolve() } }

    @objc func setLayer(_ call: CAPPluginCall) {
        guard let a = ambient(call.getObject("asset")), let slot = call.getInt("slot") else { return call.reject("slot and asset required") }
        let gain = call.getDouble("gainPos") ?? 0.5
        Task { @MainActor in
            let ok = await self.engine.setLayer(slot: slot, asset: a, gainPos: gain)
            call.resolve(["ok": ok])
        }
    }
    @objc func clearLayer(_ call: CAPPluginCall) {
        DispatchQueue.main.async { self.engine.clearLayer(slot: call.getInt("slot") ?? 0); call.resolve() }
    }
    @objc func setLayerGain(_ call: CAPPluginCall) {
        DispatchQueue.main.async { self.engine.setLayerGain(slot: call.getInt("slot") ?? 0, pos: call.getDouble("pos") ?? 0.5); call.resolve() }
    }
    @objc func setLayerMute(_ call: CAPPluginCall) {
        DispatchQueue.main.async { self.engine.setLayerMute(slot: call.getInt("slot") ?? 0, muted: call.getBool("muted") ?? false); call.resolve() }
    }
    @objc func setMaster(_ call: CAPPluginCall) { DispatchQueue.main.async { self.engine.setMaster(call.getDouble("pos") ?? 0.9); call.resolve() } }
    @objc func setMusicVolume(_ call: CAPPluginCall) { DispatchQueue.main.async { self.engine.setMusicVolume(call.getDouble("pos") ?? 0.85); call.resolve() } }
    @objc func setAmbientVolume(_ call: CAPPluginCall) { DispatchQueue.main.async { self.engine.setAmbientVolume(call.getDouble("pos") ?? 0.75); call.resolve() } }
    @objc func setMode(_ call: CAPPluginCall) {
        DispatchQueue.main.async { self.engine.setMode(AriosifiAudioEngine.Mode(rawValue: call.getString("mode") ?? "") ?? .fusion); call.resolve() }
    }
    @objc func setTier(_ call: CAPPluginCall) { DispatchQueue.main.async { self.engine.setTier(call.getString("tier") ?? "free"); call.resolve() } }
    @objc func snapshot(_ call: CAPPluginCall) { DispatchQueue.main.async { call.resolve(self.engine.snapshot()) } }
}

/// Registers the app's own plugin with the Capacitor bridge.
public class AriosifiBridgeViewController: CAPBridgeViewController {
    override public func capacitorDidLoad() {
        bridge?.registerPluginInstance(AriosifiAudioPlugin())
    }
}
