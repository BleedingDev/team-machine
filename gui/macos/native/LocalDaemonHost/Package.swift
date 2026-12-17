// swift-tools-version: 6.2
import PackageDescription

let package = Package(
  name: "LocalDaemonHost",
  platforms: [.macOS(.v26)],
  targets: [.executableTarget(name: "LocalDaemonHost", path: ".", swiftSettings: [.swiftLanguageMode(.v5)])]
)
