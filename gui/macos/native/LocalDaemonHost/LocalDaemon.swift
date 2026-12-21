import Foundation

@MainActor final class LocalDaemon: PeachModule {
  init() {}

  func isBundled() -> Bool {
    Bundle.main.url(forResource: "tm", withExtension: nil) != nil
  }

  func install() async -> String {
    guard let executable = Bundle.main.url(forResource: "tm", withExtension: nil) else {
      return "Team Machine’s bundled command is missing."
    }
    return await Task.detached {
      let process = Process()
      process.executableURL = executable
      process.arguments = ["daemon", "install"]
      process.currentDirectoryURL = FileManager.default.homeDirectoryForCurrentUser
      process.standardInput = FileHandle.nullDevice
      let pipe = Pipe()
      process.standardOutput = FileHandle.nullDevice
      process.standardError = pipe
      do {
        try process.run()
      } catch {
        return error.localizedDescription
      }
      let output = pipe.fileHandleForReading.readDataToEndOfFile()
      process.waitUntilExit()
      guard process.terminationStatus != 0 else { return "" }
      let lines = String(decoding: output, as: UTF8.self).split(whereSeparator: \.isNewline)
      let prefix = "error: "
      if let error = lines.first(where: { $0.hasPrefix(prefix) }) {
        return String(error.dropFirst(prefix.count))
      }
      // Bun reports a thrown error as `TypeError: …` after a source excerpt, not on the first line
      if let thrown = lines.first(where: { $0.range(of: #"^\w*Error: "#, options: .regularExpression) != nil }) {
        return String(thrown)
      }
      return lines.first.map(String.init)
        ?? "The Team Machine service exited with code \(process.terminationStatus)."
    }.value
  }
}
