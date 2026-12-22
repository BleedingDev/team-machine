import AVFoundation
import CoreML
import FluidAudio
import Foundation
import UIKit

// on-device speech to text through FluidAudio: Parakeet Ultra (`ultra`) and
// Phonon-2 (`phonon2`). models download only when the user asks for them in
// speech settings. split 16 kHz mono audio at pauses to keep long dictations
// within one model window per pass.

private enum FluidSpeechError: LocalizedError {
  case unknownModel(String)
  case unsupported(String)
  case notDownloaded
  case permissionDenied
  case noInput
  case alreadyRecording
  case notRecording

  var errorDescription: String? {
    switch self {
    case .unknownModel(let id): return "Unknown speech model \(id)."
    case .unsupported(let name): return "\(name) needs a newer iOS version."
    case .notDownloaded: return "Download this speech model in Speech settings first."
    case .permissionDenied: return "Microphone access is off for Team Machine."
    case .noInput: return "No microphone input is available."
    case .alreadyRecording: return "A recording is already in progress."
    case .notRecording: return "Not recording."
    }
  }
}

private func asrVersion(_ id: String) throws -> AsrModelVersion {
  switch id {
  case "parakeet-ultra": return .ultra
  case "phonon-2": return .phonon2
  default: throw FluidSpeechError.unknownModel(id)
  }
}

private func ensureSupported(_ id: String) throws {
  if id == "phonon-2" {
    guard #available(iOS 18, *) else { throw FluidSpeechError.unsupported("Phonon-2") }
  }
}

// fifo staging buffer filled synchronously from the audio tap so capture never
// spawns a Swift Task per audio callback
private final class SampleBuffer: @unchecked Sendable {
  private let lock = NSLock()
  private var pending: [Float] = []

  func append(_ ptr: UnsafeBufferPointer<Float>) {
    lock.lock()
    pending.append(contentsOf: ptr)
    lock.unlock()
  }

  func drain(into destination: inout [Float]) {
    lock.lock()
    if !pending.isEmpty {
      destination.append(contentsOf: pending)
      pending.removeAll(keepingCapacity: true)
    }
    lock.unlock()
  }

  func clear() {
    lock.lock()
    pending.removeAll(keepingCapacity: false)
    lock.unlock()
  }
}

private func rms(_ slice: ArraySlice<Float>) -> Float {
  guard !slice.isEmpty else { return 0 }
  var sum: Float = 0
  for sample in slice { sum += sample * sample }
  return sqrt(sum / Float(slice.count))
}

// picks the quietest 200 ms window center in [from, to) so prefix commits land on pauses
private func findQuietSplit(in samples: [Float], from: Int, to: Int) -> Int {
  let window = 3200
  let step = 1600
  let end = min(to, samples.count)
  guard end - from >= window else { return end }
  var bestSplit = end
  var bestEnergy = Float.greatestFiniteMagnitude
  var start = from
  while start + window <= end {
    let energy = rms(samples[start..<(start + window)])
    if energy < bestEnergy {
      bestEnergy = energy
      bestSplit = start + window / 2
    }
    start += step
  }
  return bestSplit
}

private func joinTranscript(_ committed: String, _ tail: String) -> String {
  let a = committed.trimmingCharacters(in: .whitespacesAndNewlines)
  let b = tail.trimmingCharacters(in: .whitespacesAndNewlines)
  if a.isEmpty { return b }
  if b.isEmpty { return a }
  return "\(a) \(b)"
}

// owns the loaded manager and the bounded capture buffer
private actor FluidSpeechEngine {
  private static let partialInterval = 24_000         // 1.5 s at 16 kHz
  // the first passes that return words run every 0.5 s so speech shows as soon as the model reads it
  private static let quickPartialInterval = 8_000     // 0.5 s
  private static let quickPartials = 4
  private static let pauseSamples = 9_600             // 0.6 s
  private static let commitSearchStart = 192_000      // 12 s
  private static let silenceRmsFloor: Float = 0.0025  // ~ -52 dBFS

  private let buffer: SampleBuffer
  private var loaded: (model: String, manager: AsrManager)?
  // one load serves the warm-up and the first pass that needs it
  private var loading: (model: String, task: Task<Void, Never>)?
  // after an install ios can take minutes to prepare the model for the neural engine
  // again. the cpu transcribes until then. core ml runs one load at a time, so the cpu
  // has to load first: behind the neural engine it waits just as long.
  private var interim: (model: String, manager: AsrManager)?
  private var loadError: Error?
  private var samples: [Float] = []
  private var committedText = ""
  private var lastPartialCount = 0
  private var lastSpeechEnd = 0
  private var wordPartials = 0
  private var generation: UInt64 = 0
  private var transcribing = false

  init(buffer: SampleBuffer) {
    self.buffer = buffer
  }

  func isLoaded(_ id: String) -> Bool { ready(id) != nil }

  // checking the files costs tens of milliseconds, so it runs here instead of on the main
  // thread, and only until the model is loaded.
  func isDownloaded(_ id: String) -> Bool {
    if ready(id) != nil || loading?.model == id { return true }
    guard let version = try? asrVersion(id) else { return false }
    return AsrModels.modelsExist(at: AsrModels.defaultCacheDirectory(for: version), version: version)
  }

  private func ready(_ id: String) -> AsrManager? {
    if let loaded, loaded.model == id { return loaded.manager }
    if let interim, interim.model == id { return interim.manager }
    return nil
  }

  func manager(for id: String) async throws -> AsrManager {
    if loading?.model != id, ready(id) == nil { try load(id) }
    // whichever is ready first answers.
    while true {
      if let manager = ready(id) { return manager }
      guard let loading, loading.model == id else { throw loadError ?? CancellationError() }
      try await Task.sleep(nanoseconds: 50_000_000)
    }
  }

  private func load(_ id: String) throws {
    let version = try asrVersion(id)
    guard isDownloaded(id) else { throw FluidSpeechError.notDownloaded }
    loadError = nil
    loading?.task.cancel()
    loading = (id, Task(priority: .userInitiated) {
      let cpu = try? await Self.open(version, on: .cpuOnly)
      if Task.isCancelled { return }
      interim = cpu.map { (id, $0) }
      let result = await Task.detached(priority: .utility) { try await Self.open(version, on: .cpuAndNeuralEngine) }.result
      if Task.isCancelled { return }
      loading = nil
      switch result {
      case .success(let manager):
        loaded = (id, manager)
        interim = nil
      case .failure(let error): loadError = error
      }
    })
  }

  private static func open(_ version: AsrModelVersion, on units: MLComputeUnits) async throws -> AsrManager {
    let configuration = AsrModels.defaultConfiguration()
    configuration.computeUnits = units
    let manager = AsrManager(config: .default)
    try await manager.loadModels(AsrModels.loadFromCache(configuration: configuration, version: version))
    return manager
  }

  func release() async {
    loading?.task.cancel()
    loading = nil
    interim = nil
    let previous = loaded
    loaded = nil
    await previous?.manager.cleanup()
  }

  func reset() {
    generation &+= 1
    buffer.clear()
    samples.removeAll(keepingCapacity: false)
    committedText = ""
    lastPartialCount = 0
    lastSpeechEnd = 0
    wordPartials = 0
  }

  func partial(model id: String, background: Bool) async throws -> String? {
    guard !transcribing else { return nil }
    let previousCount = samples.count
    buffer.drain(into: &samples)
    guard samples.count > previousCount else { return nil }

    // a pass that ended mid-word needs one more decode with trailing silence.
    for start in stride(from: previousCount, to: samples.count, by: 1600) {
      let end = min(start + 1600, samples.count)
      if rms(samples[start..<end]) >= Self.silenceRmsFloor { lastSpeechEnd = end }
    }
    let paused = samples.count - lastSpeechEnd >= Self.pauseSamples
    let needsTail = lastSpeechEnd > 0 && lastPartialCount < lastSpeechEnd + Self.pauseSamples
    let interval = wordPartials < Self.quickPartials ? Self.quickPartialInterval : Self.partialInterval
    // offscreen, commit full chunks but leave the live tail for resume or stop.
    guard samples.count >= ASRConstants.maxModelSamples ||
      (!background && needsTail && (paused || samples.count - lastPartialCount >= interval))
    else { return nil }
    let text = try await transcribe(model: id, includeTail: !background)
    if !text.isEmpty { wordPartials += 1 }
    return text
  }

  func final(model id: String) async throws -> String {
    let startGen = generation
    while transcribing {
      try await Task.sleep(nanoseconds: 50_000_000)
      guard generation == startGen else { return "" }
    }
    buffer.drain(into: &samples)
    let text = try await transcribe(model: id)
    guard generation == startGen else { return "" }
    reset()
    return text
  }

  private func transcribe(model id: String, includeTail: Bool = true) async throws -> String {
    let startGen = generation
    transcribing = true
    defer { transcribing = false }
    // a longer input makes fluidaudio split the same audio into overlapping windows again.
    while samples.count >= ASRConstants.maxModelSamples {
      let split = findQuietSplit(in: samples, from: Self.commitSearchStart, to: ASRConstants.maxModelSamples)
      let chunkText = try await run(model: id, audio: Array(samples[..<split]))
      guard generation == startGen else { return "" }
      committedText = joinTranscript(committedText, chunkText)
      samples.removeFirst(split)
      lastSpeechEnd = max(0, lastSpeechEnd - split)
      lastPartialCount = 0
    }
    guard includeTail else { return committedText }
    let tail = samples
    let text = tail.count > 1600 ? try await run(model: id, audio: tail) : ""
    guard generation == startGen else { return "" }
    lastPartialCount = tail.count
    return joinTranscript(committedText, text)
  }

  func file(model id: String, url: URL) async throws -> String {
    let manager = try await manager(for: id)
    var state = TdtDecoderState.make(decoderLayers: await manager.decoderLayerCount)
    return try await manager.transcribe(url, decoderState: &state).text
  }

  private func run(model id: String, audio: [Float]) async throws -> String {
    let manager = try await manager(for: id)
    var state = TdtDecoderState.make(decoderLayers: await manager.decoderLayerCount)
    return try await manager.transcribe(audio, decoderState: &state).text
  }
}

private final class AudioCapture: @unchecked Sendable {
  private let queue = DispatchQueue(label: "tm.fluid-speech.audio")
  private var engine: AVAudioEngine?

  func start(_ samples: SampleBuffer) async throws {
    try await withCheckedThrowingContinuation { continuation in
      queue.async {
        continuation.resume(with: Result { try self.begin(samples) })
      }
    }
  }

  private func begin(_ sampleBuffer: SampleBuffer) throws {
    let session = AVAudioSession.sharedInstance()
    try session.setCategory(.playAndRecord, mode: .measurement, options: [.defaultToSpeaker, .allowBluetoothHFP])
    try session.setActive(true)
    defer {
      if engine == nil { try? session.setActive(false, options: .notifyOthersOnDeactivation) }
    }

    // bind a fresh input bus to the route chosen at activation.
    let audioEngine = AVAudioEngine()
    let input = audioEngine.inputNode
    // a fresh engine's output format can lag the hardware's right after the previous
    // session deactivates, so the tap converts each buffer from the format it arrives in.
    let inputFormat = input.outputFormat(forBus: 0)
    guard inputFormat.sampleRate > 0, inputFormat.channelCount > 0,
      let target = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 16000, channels: 1, interleaved: false)
    else { throw FluidSpeechError.noInput }

    var converter: AVAudioConverter?
    let tap: AVAudioNodeTapBlock = { buffer, _ in
      if converter?.inputFormat != buffer.format { converter = AVAudioConverter(from: buffer.format, to: target) }
      guard let converter else { return }
      let capacity = AVAudioFrameCount(Double(buffer.frameLength) * 16000 / buffer.format.sampleRate) + 16
      guard let out = AVAudioPCMBuffer(pcmFormat: target, frameCapacity: capacity) else { return }
      var consumed = false
      var error: NSError?
      converter.convert(to: out, error: &error) { _, status in
        if consumed {
          status.pointee = .noDataNow
          return nil
        }
        consumed = true
        status.pointee = .haveData
        return buffer
      }
      guard error == nil, let channel = out.floatChannelData?[0] else { return }
      sampleBuffer.append(UnsafeBufferPointer(start: channel, count: Int(out.frameLength)))
    }
    // taps accept 100–400 ms, including on lower-rate bluetooth routes.
    let frames = AVAudioFrameCount(inputFormat.sampleRate / 10)
    if #available(iOS 27, *) {
      // the throwing AVAudioNodeTapBlock overload avoids copying each buffer for the converter.
      try input.__installTap(onBus: 0, bufferSize: frames, format: nil, error: (), block: tap)
    } else {
      input.installTap(onBus: 0, bufferSize: frames, format: nil, block: tap)
    }
    do {
      try audioEngine.start()
      engine = audioEngine
    } catch {
      input.removeTap(onBus: 0)
      throw error
    }
  }

  func stop() {
    queue.async {
      guard let engine = self.engine else { return }
      engine.stop()
      engine.inputNode.removeTap(onBus: 0)
      self.engine = nil
      try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }
  }
}

@MainActor final class FluidSpeech: PeachModule {
  private let sampleBuffer = SampleBuffer()
  private let engine: FluidSpeechEngine
  private let capture = AudioCapture()
  private var starting = false
  private var recordingModel: String?
  private var partialTask: Task<Void, Never>?
  private var lastPartial = ""
  private var downloadProgress: ((String, Double) -> Void)?
  private var partialTranscript: ((String) -> Void)?

  init() {
    let engine = FluidSpeechEngine(buffer: sampleBuffer)
    self.engine = engine
    // the model stays loaded so every press finds it ready; it is dropped only when
    // ios asks for memory back, and the next launch or resume warm-up reloads it.
    _ = NotificationCenter.default.addObserver(
      forName: UIApplication.didReceiveMemoryWarningNotification, object: nil, queue: .main
    ) { [weak self] _ in
      MainActor.assumeIsolated {
        guard let self, !self.starting, self.recordingModel == nil else { return }
        Task { await engine.release() }
      }
    }
  }

  func onDownloadProgress(_ handler: @escaping (String, Double) -> Void) {
    downloadProgress = handler
  }

  func onPartial(_ handler: @escaping (String) -> Void) {
    partialTranscript = handler
  }

  func isSupported(_ id: String) -> Bool {
    (try? ensureSupported(id)) != nil
  }

  func isModelReady(_ id: String) async throws -> Bool {
    await engine.isDownloaded(id)
  }

  func downloadModel(_ id: String) async throws {
    try ensureSupported(id)
    let version = try asrVersion(id)
    try await AsrModels.download(version: version) { [weak self] progress in
      DispatchQueue.main.async { [weak self] in
        self?.downloadProgress?(id, progress.fractionCompleted)
      }
    }
  }

  func deleteModel(_ id: String) async throws {
    let version = try asrVersion(id)
    await engine.release()
    let dir = AsrModels.defaultCacheDirectory(for: version)
    try await Task.detached(priority: .utility) {
      if FileManager.default.fileExists(atPath: dir.path) { try FileManager.default.removeItem(at: dir) }
    }.value
  }

  func loadModel(_ id: String) async throws {
    try ensureSupported(id)
    if let recordingModel, recordingModel != id { return }
    _ = try await engine.manager(for: id)
  }

  func startRecording(_ id: String) async throws -> Bool {
    try ensureSupported(id)
    guard !starting, recordingModel == nil else { throw FluidSpeechError.alreadyRecording }
    starting = true
    defer { starting = false }
    guard await AVAudioApplication.requestRecordPermission() else { throw FluidSpeechError.permissionDenied }
    guard await engine.isDownloaded(id) else { throw FluidSpeechError.notDownloaded }
    await engine.reset()
    try await capture.start(sampleBuffer)
    recordingModel = id
    lastPartial = ""
    partialTask = Task { [weak self] in
      while !Task.isCancelled {
        try? await Task.sleep(nanoseconds: 100_000_000)
        guard let self, !Task.isCancelled, let model = self.recordingModel else { return }
        let background = UIApplication.shared.applicationState == .background
        if let text = try? await self.engine.partial(model: model, background: background), !Task.isCancelled, text != self.lastPartial {
          self.lastPartial = text
          self.partialTranscript?(text)
        }
      }
    }
    return await engine.isLoaded(id)
  }

  func stopRecording() async throws -> String {
    guard let id = recordingModel else { throw FluidSpeechError.notRecording }
    endCapture()
    return try await engine.final(model: id)
  }

  func cancelRecording() {
    endCapture()
    Task { [engine] in await engine.reset() }
  }

  func transcribeFile(_ id: String, _ path: String) async throws -> String {
    try ensureSupported(id)
    return try await engine.file(model: id, url: URL(fileURLWithPath: path))
  }

  private func endCapture() {
    partialTask?.cancel()
    partialTask = nil
    recordingModel = nil
    capture.stop()
  }
}
