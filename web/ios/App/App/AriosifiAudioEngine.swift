// Ariosifi native audio engine for iOS / iPadOS (docs/native-audio-contract.md).
//
// Graph (AVAudioEngine):
//   voice A player → voice A gain ┐
//   voice B player → voice B gain ┴→ musicBus → modeMusic ┐
//   slot 0..3 (looping buffer player or procedural source) → user gain → mute gain → ambientBus → modeAmbient ┴→ limiter → main mixer
//
// Ownership mirrors the web engine: voice gains belong to transitions, layer user gain to the
// layer slider, mute gain to mute/tier, buses to the quick mixer, mode gains to the mode, and the
// main mixer to master volume. Nothing on the music path starts or stops an ambient source.

import AVFoundation
import MediaPlayer

struct NativeTrack {
    let id: String
    let title: String
    let station: String
    let url: URL
    let durationSec: Double
}

enum NativeAmbient {
    case loop(id: String, title: String, url: URL, loopStart: Double, loopEnd: Double)
    case procedural(id: String, title: String, color: String)
    var id: String {
        switch self { case .loop(let id, _, _, _, _), .procedural(let id, _, _): return id }
    }
}

/// Slider position 0..1 to linear gain, identical to web/src/audio/curves.ts sliderToGain.
func sliderToGain(_ pos: Double, rangeDb: Double = 48) -> Float {
    let p = min(1, max(0, pos))
    if p == 0 { return 0 }
    let g = pow(10, (-rangeDb * (1 - p)) / 20)
    return Float(g * min(1, p / 0.05))
}

/// Smooth gain changes on a mixer node's outputVolume (AVAudioMixerNode has no parameter automation).
final class Ramp {
    let node: AVAudioMixerNode
    private var from: Float = 0, to: Float = 0, start: CFTimeInterval = 0, dur: CFTimeInterval = 0
    var target: Float { to }
    init(_ node: AVAudioMixerNode, value: Float) {
        self.node = node; node.outputVolume = value; from = value; to = value
    }
    func go(_ value: Float, seconds: Double, curve: @escaping (Double) -> Double = { $0 }) {
        from = node.outputVolume; to = value; start = CACurrentMediaTime(); dur = max(0.005, seconds); self.curve = curve
    }
    private var curve: (Double) -> Double = { $0 }
    /// Returns true while still moving.
    func step(_ now: CFTimeInterval) -> Bool {
        let x = min(1, (now - start) / dur)
        let k = Float(curve(x))
        node.outputVolume = from + (to - from) * k
        return x < 1
    }
}

final class AriosifiAudioEngine {
    enum Mode: String { case music, soundscapes, fusion }

    struct Voice {
        let player = AVAudioPlayerNode()
        let gain = AVAudioMixerNode()
        var ramp: Ramp!
        var track: NativeTrack?
        var file: AVAudioFile?
        var startOffset: Double = 0
    }

    final class Layer {
        let asset: NativeAmbient
        let source: AVAudioNode
        let userGain = AVAudioMixerNode()
        let muteGain = AVAudioMixerNode()
        var userRamp: Ramp!
        var muteRamp: Ramp!
        var gainPos: Double
        var muted: Bool
        let startedAt: CFTimeInterval
        var startCount: Int
        let loopLen: Double
        init(asset: NativeAmbient, source: AVAudioNode, gainPos: Double, muted: Bool, startCount: Int, loopLen: Double) {
            self.asset = asset; self.source = source; self.gainPos = gainPos; self.muted = muted
            self.startedAt = CACurrentMediaTime(); self.startCount = startCount; self.loopLen = loopLen
        }
    }

    // Events to JavaScript
    var onTrackChange: ((NativeTrack?) -> Void)?
    var onNeedUpcoming: ((Int) -> Void)?
    var onStatus: ((String, String) -> Void)?
    var onEvent: ((String, [String: Any]) -> Void)?

    let engine = AVAudioEngine()
    private let musicBus = AVAudioMixerNode()
    private let ambientBus = AVAudioMixerNode()
    private let modeMusic = AVAudioMixerNode()
    private let modeAmbient = AVAudioMixerNode()
    private let limiter: AVAudioUnitEffect
    private var voices = [Voice(), Voice()]
    private var active = 0
    private var layers: [Layer?] = [nil, nil, nil, nil]
    private var ramps: [Ramp] = []
    private var masterRamp: Ramp!
    private var busRamps: [String: Ramp] = [:]
    private var timer: DispatchSourceTimer?
    private let format: AVAudioFormat

    private(set) var userPaused = true
    private var wasPlayingBeforeInterruption = false
    private(set) var mode: Mode = .fusion
    private(set) var tier = "free"
    var crossfadeSec = 6.0
    var skipFadeSec = 2.5
    private(set) var transitioning = false
    private var queued: (NativeTrack, Double)?
    private(set) var transitions = 0
    private(set) var failedLoads = 0
    var upcoming: [NativeTrack] = []
    private var masterPos = 0.9

    var layerCap: Int { tier == "plus" ? 4 : 1 }
    var current: NativeTrack? { voices[active].track }

    init() {
        format = AVAudioFormat(standardFormatWithSampleRate: 48000, channels: 2)!
        let desc = AudioComponentDescription(componentType: kAudioUnitType_Effect, componentSubType: kAudioUnitSubType_PeakLimiter,
                                             componentManufacturer: kAudioUnitManufacturer_Apple, componentFlags: 0, componentFlagsMask: 0)
        limiter = AVAudioUnitEffect(audioComponentDescription: desc)
        for n in [musicBus, ambientBus, modeMusic, modeAmbient, limiter] as [AVAudioNode] { engine.attach(n) }
        engine.connect(musicBus, to: modeMusic, format: format)
        engine.connect(ambientBus, to: modeAmbient, format: format)
        engine.connect(modeMusic, to: limiter, format: format)
        engine.connect(modeAmbient, to: limiter, format: format)
        engine.connect(limiter, to: engine.mainMixerNode, format: format)
        for i in 0..<2 {
            engine.attach(voices[i].player); engine.attach(voices[i].gain)
            engine.connect(voices[i].player, to: voices[i].gain, format: format)
            engine.connect(voices[i].gain, to: musicBus, format: format)
            voices[i].ramp = Ramp(voices[i].gain, value: 0)
            ramps.append(voices[i].ramp)
        }
        masterRamp = Ramp(engine.mainMixerNode, value: sliderToGain(0.9))
        busRamps = ["music": Ramp(musicBus, value: sliderToGain(0.85)), "ambient": Ramp(ambientBus, value: sliderToGain(0.75)),
                    "modeMusic": Ramp(modeMusic, value: 1), "modeAmbient": Ramp(modeAmbient, value: 1)]
        ramps += [masterRamp] + Array(busRamps.values)
        observeSession()
        setupRemoteCommands()
    }

    // MARK: audio session and engine lifecycle

    private func activateSession() throws {
        let s = AVAudioSession.sharedInstance()
        try s.setCategory(.playback, mode: .default, options: [])
        try s.setActive(true)
    }

    private func startEngineIfNeeded() throws {
        if !engine.isRunning {
            engine.prepare()
            try engine.start()
        }
        if timer == nil {
            let t = DispatchSource.makeTimerSource(queue: .main)
            t.schedule(deadline: .now(), repeating: .milliseconds(10))
            t.setEventHandler { [weak self] in self?.tick() }
            t.resume()
            timer = t
        }
    }

    private func observeSession() {
        let nc = NotificationCenter.default
        nc.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: .main) { [weak self] n in
            guard let self, let info = n.userInfo, let raw = info[AVAudioSessionInterruptionTypeKey] as? UInt,
                  let type = AVAudioSession.InterruptionType(rawValue: raw) else { return }
            if type == .began {
                self.wasPlayingBeforeInterruption = !self.userPaused
                self.pausePlayers()
                self.onEvent?("interruption", ["state": "began"])
            } else {
                let opts = AVAudioSession.InterruptionOptions(rawValue: (info[AVAudioSessionInterruptionOptionKey] as? UInt) ?? 0)
                let should = opts.contains(.shouldResume)
                self.onEvent?("interruption", ["state": "ended", "shouldResume": should])
                if should && self.wasPlayingBeforeInterruption { self.resume(masterPos: self.masterPos) }
            }
        }
        nc.addObserver(forName: AVAudioSession.routeChangeNotification, object: nil, queue: .main) { [weak self] n in
            guard let self, let raw = n.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt,
                  let reason = AVAudioSession.RouteChangeReason(rawValue: raw) else { return }
            self.onEvent?("routeChange", ["reason": raw])
            // Headphones or Bluetooth went away: pause rather than play out of the speaker.
            if reason == .oldDeviceUnavailable { self.pause() }
        }
        nc.addObserver(forName: .AVAudioEngineConfigurationChange, object: engine, queue: .main) { [weak self] _ in
            guard let self else { return }
            // The engine stops itself on hardware changes; restart and keep every node's state.
            if !self.userPaused {
                try? self.engine.start()
                for v in self.voices where v.track != nil { v.player.play() }
                for l in self.layers.compactMap({ $0 }) { (l.source as? AVAudioPlayerNode)?.play() }
            }
        }
        nc.addObserver(forName: AVAudioSession.mediaServicesWereResetNotification, object: nil, queue: .main) { [weak self] _ in
            self?.onStatus?("Audio services restarted. Press Play to continue.", "warn")
            self?.userPaused = true
        }
    }

    private func setupRemoteCommands() {
        let c = MPRemoteCommandCenter.shared()
        c.playCommand.addTarget { [weak self] _ in self?.resume(masterPos: self?.masterPos ?? 0.9); return .success }
        c.pauseCommand.addTarget { [weak self] _ in self?.pause(); return .success }
        c.togglePlayPauseCommand.addTarget { [weak self] _ in
            guard let self else { return .commandFailed }
            self.userPaused ? self.resume(masterPos: self.masterPos) : self.pause()
            return .success
        }
        c.nextTrackCommand.addTarget { [weak self] _ in self?.skip(); return .success }
    }

    private func updateNowPlaying() {
        guard let t = current else { MPNowPlayingInfoCenter.default().nowPlayingInfo = nil; return }
        MPNowPlayingInfoCenter.default().nowPlayingInfo = [
            MPMediaItemPropertyTitle: t.title,
            MPMediaItemPropertyArtist: "Ariosifi",
            MPMediaItemPropertyAlbumTitle: t.station,
            MPMediaItemPropertyPlaybackDuration: t.durationSec,
            MPNowPlayingInfoPropertyElapsedPlaybackTime: musicTime(active),
            MPNowPlayingInfoPropertyPlaybackRate: userPaused ? 0.0 : 1.0,
        ]
        MPRemoteCommandCenter.shared().nextTrackCommand.isEnabled = mode != .soundscapes
    }

    // MARK: transport

    func resume(masterPos: Double) {
        self.masterPos = masterPos
        do {
            try activateSession()
            try startEngineIfNeeded()
        } catch {
            onStatus?("Couldn't start audio: \(error.localizedDescription)", "error")
            return
        }
        userPaused = false
        for v in voices where v.track != nil { v.player.play() }
        for l in layers.compactMap({ $0 }) { (l.source as? AVAudioPlayerNode)?.play() }
        masterRamp.go(sliderToGain(masterPos), seconds: 0.25)
        updateNowPlaying()
    }

    func pause() {
        userPaused = true
        masterRamp.go(0, seconds: 0.15)
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.18) { [weak self] in
            guard let self, self.userPaused else { return }
            self.pausePlayers()
            self.updateNowPlaying()
        }
    }

    private func pausePlayers() {
        for v in voices where v.track != nil { v.player.pause() }
        for l in layers.compactMap({ $0 }) { (l.source as? AVAudioPlayerNode)?.pause() }
        engine.pause()
    }

    // MARK: music

    private func cachedFile(for url: URL) async throws -> URL {
        let dir = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("media", isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let name = url.path.replacingOccurrences(of: "/", with: "_")
        let dest = dir.appendingPathComponent(name)
        if FileManager.default.fileExists(atPath: dest.path) { return dest }
        if url.isFileURL { return url }
        let (tmp, resp) = try await URLSession.shared.download(from: url)
        guard let http = resp as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            throw NSError(domain: "ariosifi", code: (resp as? HTTPURLResponse)?.statusCode ?? -1)
        }
        try? FileManager.default.removeItem(at: dest)
        try FileManager.default.moveItem(at: tmp, to: dest)
        return dest
    }

    private func musicTime(_ i: Int) -> Double {
        let v = voices[i]
        guard v.track != nil, let nt = v.player.lastRenderTime, let pt = v.player.playerTime(forNodeTime: nt) else { return v.startOffset }
        return v.startOffset + Double(pt.sampleTime) / pt.sampleRate
    }

    @discardableResult
    func transitionTo(_ track: NativeTrack, fade: Double? = nil) async -> String {
        let f0 = fade ?? crossfadeSec
        if transitioning { queued = (track, f0); return "queued" }
        transitioning = true
        let outIdx = active, inIdx = 1 - active
        do {
            let local = try await cachedFile(for: track.url)
            let file = try AVAudioFile(forReading: local)
            voices[inIdx].player.stop()
            voices[inIdx].file = file
            voices[inIdx].track = track
            voices[inIdx].startOffset = 0
            voices[inIdx].ramp.go(0, seconds: 0.005)
            voices[inIdx].player.scheduleFile(file, at: nil, completionHandler: nil)
            if !userPaused { try startEngineIfNeeded(); voices[inIdx].player.play() }
        } catch {
            failedLoads += 1
            voices[inIdx].track = nil
            transitioning = false
            onStatus?("Couldn't load \"\(track.title)\". Still playing what you had.", "warn")
            runQueued()
            return "failed"
        }
        let hasOut = voices[outIdx].track != nil
        let f = hasOut ? f0 : min(f0, 1.5)
        voices[inIdx].ramp.go(1, seconds: f) { sin($0 * .pi / 2) }
        // Equal-power fade out: volume = start * cos(x * pi/2), written as progress toward 0.
        if hasOut { voices[outIdx].ramp.go(0, seconds: f) { 1 - cos($0 * .pi / 2) } }
        active = inIdx
        transitions += 1
        if let i = upcoming.firstIndex(where: { $0.id == track.id }) { upcoming.removeSubrange(0...i) }
        onTrackChange?(track)
        if upcoming.count < 3 { onNeedUpcoming?(upcoming.count) }
        updateNowPlaying()
        try? await Task.sleep(nanoseconds: UInt64((f + 0.06) * 1_000_000_000))
        if hasOut {
            voices[outIdx].player.stop()
            voices[outIdx].track = nil
            voices[outIdx].file = nil
        }
        transitioning = false
        runQueued()
        return "done"
    }

    private func runQueued() {
        guard let (t, f) = queued else { return }
        queued = nil
        Task { @MainActor in await self.transitionTo(t, fade: f) }
    }

    /// Next track from the native queue, so playback continues while JavaScript is suspended.
    private func nextFromQueue() -> NativeTrack? {
        upcoming.first(where: { $0.id != current?.id })
    }

    func skip() {
        guard let next = nextFromQueue() else { onNeedUpcoming?(0); return }
        Task { @MainActor in await self.transitionTo(next, fade: self.skipFadeSec) }
    }

    func stopMusic() {
        for i in 0..<2 {
            voices[i].ramp.go(0, seconds: 0.6)
            let p = voices[i].player
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.7) { p.stop() }
            voices[i].track = nil
        }
        onTrackChange?(nil)
        updateNowPlaying()
    }

    private var lastNowPlaying: CFTimeInterval = 0
    private func tick() {
        let now = CACurrentMediaTime()
        for r in ramps { _ = r.step(now) }
        for l in layers.compactMap({ $0 }) { _ = l.userRamp.step(now); _ = l.muteRamp.step(now) }
        retiring.removeAll { r in
            let moving = r.userRamp.step(now)
            if !moving { self.detach(r) }
            return !moving
        }
        // Auto-advance at a safe boundary near the end of the track.
        if !transitioning, !userPaused, let t = current, t.durationSec > 0 {
            let left = t.durationSec - musicTime(active)
            if left <= crossfadeSec + 0.3, let next = nextFromQueue() {
                Task { @MainActor in await self.transitionTo(next) }
            }
        }
        if now - lastNowPlaying > 5 { lastNowPlaying = now; if current != nil { updateNowPlaying() } }
    }

    // MARK: ambient layers

    private var buffers: [String: AVAudioPCMBuffer] = [:]
    private var retiring: [Layer] = []

    /// Decode the whole file, heal the seam with the lead-in (same as web healLoopSeam), and return only the loop region.
    private func loopBuffer(id: String, url: URL, loopStart: Double, loopEnd: Double) async throws -> AVAudioPCMBuffer {
        if let b = buffers[id] { return b }
        let local = try await cachedFile(for: url)
        let file = try AVAudioFile(forReading: local, commonFormat: .pcmFormatFloat32, interleaved: false)
        let fmt = file.processingFormat
        guard let all = AVAudioPCMBuffer(pcmFormat: fmt, frameCapacity: AVAudioFrameCount(file.length)) else { throw NSError(domain: "ariosifi", code: -2) }
        try file.read(into: all)
        let sr = fmt.sampleRate
        let s = Int((loopStart * sr).rounded()), e = Int((loopEnd * sr).rounded())
        guard e <= Int(all.frameLength), s > 0, e > s else { throw NSError(domain: "ariosifi", code: -3) }
        let fade = min(Int(0.01 * sr), s)
        let n = e - s
        guard let loop = AVAudioPCMBuffer(pcmFormat: fmt, frameCapacity: AVAudioFrameCount(n)) else { throw NSError(domain: "ariosifi", code: -4) }
        loop.frameLength = AVAudioFrameCount(n)
        for c in 0..<Int(fmt.channelCount) {
            let src = all.floatChannelData![c], dst = loop.floatChannelData![c]
            for i in 0..<fade {
                let w = Float(i + 1) / Float(fade)
                src[e - fade + i] = src[e - fade + i] * (1 - w) + src[s - fade + i] * w
            }
            dst.update(from: src + s, count: n)
        }
        buffers[id] = loop
        return loop
    }

    /// Continuous DC-free colored noise (same filters as web/src/audio/worklets.js).
    /// State lives in memory allocated once, so the render callback never allocates on the audio thread.
    private func noiseSource(color: String) -> AVAudioSourceNode {
        // per channel: 7 pink filter states, brown, dcx, dcy
        let state = UnsafeMutablePointer<Float>.allocate(capacity: 20)
        state.initialize(repeating: 0, count: 20)
        let pink = color == "pink"
        return AVAudioSourceNode(format: format) { _, _, frameCount, abl -> OSStatus in
            let list = UnsafeMutableAudioBufferListPointer(abl)
            for (c, buf) in list.enumerated() {
                let s = state + (c < 2 ? c : 1) * 10
                let out = buf.mData!.assumingMemoryBound(to: Float.self)
                for i in 0..<Int(frameCount) {
                    let w = Float.random(in: -1...1)
                    var y: Float
                    if pink {
                        s[0] = 0.99886 * s[0] + w * 0.0555179
                        s[1] = 0.99332 * s[1] + w * 0.0750759
                        s[2] = 0.969 * s[2] + w * 0.153852
                        s[3] = 0.8665 * s[3] + w * 0.3104856
                        s[4] = 0.55 * s[4] + w * 0.5329522
                        s[5] = -0.7616 * s[5] - w * 0.016898
                        y = (s[0] + s[1] + s[2] + s[3] + s[4] + s[5] + s[6] + w * 0.5362) * 0.11
                        s[6] = w * 0.115926
                    } else {
                        s[7] = (s[7] + 0.02 * w) / 1.02
                        y = s[7] * 3.5
                    }
                    let dc = y - s[8] + 0.9995 * s[9]
                    s[8] = y
                    s[9] = dc
                    out[i] = dc
                }
            }
            return noErr
        }
    }

    func setLayer(slot: Int, asset: NativeAmbient, gainPos: Double) async -> Bool {
        guard slot < layerCap else {
            onStatus?("Your plan includes \(layerCap) background layer\(layerCap > 1 ? "s" : "").", "info")
            return false
        }
        let source: AVAudioNode
        var loopLen = 0.0
        var buffer: AVAudioPCMBuffer?
        do {
            switch asset {
            case .loop(let id, _, let url, let ls, let le):
                buffer = try await loopBuffer(id: id, url: url, loopStart: ls, loopEnd: le)
                source = AVAudioPlayerNode()
                loopLen = le - ls
            case .procedural(_, _, let color):
                source = noiseSource(color: color)
            }
        } catch {
            onStatus?("Couldn't load a background sound. Other sounds keep playing.", "warn")
            return false
        }
        let prev = layers[slot]
        let l = Layer(asset: asset, source: source, gainPos: gainPos, muted: prev?.muted ?? false,
                      startCount: (prev?.startCount ?? 0) + 1, loopLen: loopLen)
        engine.attach(source); engine.attach(l.userGain); engine.attach(l.muteGain)
        let srcFormat = buffer?.format ?? format
        engine.connect(source, to: l.userGain, format: srcFormat)
        engine.connect(l.userGain, to: l.muteGain, format: format)
        engine.connect(l.muteGain, to: ambientBus, format: format)
        l.userRamp = Ramp(l.userGain, value: 0)
        l.muteRamp = Ramp(l.muteGain, value: l.muted ? 0 : 1)
        if let p = source as? AVAudioPlayerNode, let buf = buffer {
            p.scheduleBuffer(buf, at: nil, options: .loops, completionHandler: nil)
            if !userPaused { try? startEngineIfNeeded(); p.play() }
        }
        l.userRamp.go(sliderToGain(gainPos), seconds: 1.5)
        layers[slot] = l
        if let prev { retire(prev) }
        return true
    }

    private func retire(_ l: Layer) {
        l.userRamp.go(0, seconds: 1.2)
        retiring.append(l)
    }

    private func detach(_ l: Layer) {
        (l.source as? AVAudioPlayerNode)?.stop()
        for n in [l.source, l.userGain, l.muteGain] { engine.detach(n) }
    }

    func clearLayer(slot: Int) {
        guard let l = layers[slot] else { return }
        layers[slot] = nil
        retire(l)
    }

    func setLayerGain(slot: Int, pos: Double) {
        guard let l = layers[slot] else { return }
        l.gainPos = pos
        l.userRamp.go(sliderToGain(pos), seconds: 0.08)
    }

    func setLayerMute(slot: Int, muted: Bool) {
        guard let l = layers[slot] else { return }
        l.muted = muted
        l.muteRamp.go(muted || slot >= layerCap ? 0 : 1, seconds: 0.12)
    }

    // MARK: mixer, mode, tier

    func setMaster(_ pos: Double) { masterPos = pos; if !userPaused { masterRamp.go(sliderToGain(pos), seconds: 0.08) } }
    func setMusicVolume(_ pos: Double) { busRamps["music"]!.go(sliderToGain(pos), seconds: 0.08) }
    func setAmbientVolume(_ pos: Double) { busRamps["ambient"]!.go(sliderToGain(pos), seconds: 0.08) }

    func setMode(_ m: Mode) {
        mode = m
        busRamps["modeMusic"]!.go(m == .soundscapes ? 0 : 1, seconds: 0.8)
        busRamps["modeAmbient"]!.go(m == .music ? 0 : 1, seconds: 0.8)
        updateNowPlaying()
    }

    func setTier(_ t: String) {
        tier = t
        for (i, l) in layers.enumerated() { l?.muteRamp.go((l?.muted ?? false) || i >= layerCap ? 0 : 1, seconds: 0.6) }
    }

    // MARK: inspection

    func snapshot() -> [String: Any] {
        let now = CACurrentMediaTime()
        return [
            "contextState": engine.isRunning ? "running" : (userPaused ? "suspended" : "interrupted"),
            "mode": mode.rawValue,
            "tier": tier,
            "transitioning": transitioning,
            "transitions": transitions,
            "failedLoads": failedLoads,
            "stalls": 0,
            "activeVoice": active,
            "music": (0..<2).map { i -> [String: Any] in
                ["id": (voices[i].track?.id as Any?) ?? NSNull(), "time": musicTime(i), "gain": Double(voices[i].gain.outputVolume), "paused": userPaused]
            },
            "layers": layers.enumerated().map { (i, l) -> Any in
                guard let l else { return NSNull() }
                let elapsed = now - l.startedAt
                return [
                    "id": l.asset.id,
                    "playhead": l.loopLen > 0 ? elapsed.truncatingRemainder(dividingBy: l.loopLen) : elapsed,
                    "startCount": l.startCount,
                    "gainPos": l.gainPos,
                    "muted": l.muted,
                    "suspendedByTier": i >= layerCap,
                ] as [String: Any]
            },
        ]
    }
}
