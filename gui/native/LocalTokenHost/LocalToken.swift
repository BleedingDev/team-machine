import Foundation
import Security

struct LaunchCredentials: Codable, Sendable {
  let localToken: String
  let pairedURL: String
  let pairedToken: String
}

@MainActor final class LocalToken: PeachModule {
  init() {}

  func readLaunchCredentials() async -> LaunchCredentials {
    await Task.detached(priority: .userInitiated) {
      Self.loadLaunchCredentials()
    }.value
  }

  private nonisolated static func loadLaunchCredentials() -> LaunchCredentials {
    importFleetConnection()
    let environment = ProcessInfo.processInfo.environment
    return LaunchCredentials(
      localToken: localDaemonToken(environment),
      pairedURL: environment["TM_PAIRED_DAEMON_URL"]?.trimmingCharacters(in: .whitespacesAndNewlines) ?? "",
      pairedToken: environment["TM_PAIRED_DAEMON_TOKEN"]?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    )
  }

  private nonisolated static func importFleetConnection() {
    guard
      let source = Bundle.main.object(forInfoDictionaryKey: "TeamMachineFleetImportAccessGroup") as? String,
      let destination = Bundle.main.object(forInfoDictionaryKey: "OneSecureStoreAccessGroup") as? String,
      source != destination
    else { return }
    // moving to a new iPhone carries the app's settings and only part of its keychain,
    // so the record of the import stays on this device beside the connection it describes
    let service = "One.SecureStore"
    let imported = "agentbus.fleet-imported"
    guard readKeychain(imported, service: service, group: destination) == nil else { return }
    let recordImport = { storeFleetItem(Data("1".utf8), key: imported, service: service, group: destination) }

    let profile = "agentbus.profile"
    let vaultKey = "agentbus.encryption.v1"
    let vaultService = "dev.tamagui.agentbus.encryption.v1"
    if readFleetItem(profile, service: service, legacyService: "app", group: destination) != nil,
      readFleetItem("agentbus.url", service: service, legacyService: "app", group: destination) != nil,
      readFleetItem(vaultKey, service: vaultService, legacyService: vaultService, group: destination) != nil
    {
      _ = recordImport()
      return
    }
    guard
      let savedProfile = readFleetItem(profile, service: service, legacyService: "app", group: source),
      var json = try? JSONSerialization.jsonObject(with: savedProfile) as? [String: Any]
    else { return }
    // a route picked on the old phone would be the only one this phone ever tries
    json["transport"] = nil
    guard let importedProfile = try? JSONSerialization.data(withJSONObject: json) else { return }

    let vault = readFleetItem(vaultKey, service: vaultService, legacyService: vaultService, group: source)
    if json["cloudEnrollment"] != nil && vault == nil { return }
    if let vault,
      !storeFleetItem(vault, key: vaultKey, service: vaultService, group: destination)
    {
      return
    }
    for key in ["agentbus.url", "agentbus.token", "agentbus.pin"] {
      if let value = readFleetItem(key, service: service, legacyService: "app", group: source),
        !storeFleetItem(value, key: key, service: service, group: destination)
      {
        return
      }
    }
    if storeFleetItem(importedProfile, key: profile, service: service, group: destination) { _ = recordImport() }
  }

  private nonisolated static func readFleetItem(_ key: String, service: String, legacyService: String, group: String) -> Data? {
    let encodedKey = Data(key.utf8)
    return readKeychain(key, service: service, group: group)
      ?? readKeychain(encodedKey, service: legacyService + ":no-auth", group: group)
      ?? readKeychain(encodedKey, service: legacyService, group: group)
  }

  private nonisolated static func readKeychain(_ account: Any, service: String, group: String) -> Data? {
    let query: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrAccount as String: account,
      kSecAttrService as String: service,
      kSecAttrAccessGroup as String: group,
      kSecReturnData as String: true,
      kSecMatchLimit as String: kSecMatchLimitOne,
    ]
    var item: CFTypeRef?
    guard SecItemCopyMatching(query as CFDictionary, &item) == errSecSuccess else { return nil }
    return item as? Data
  }

  private nonisolated static func storeFleetItem(_ value: Data, key: String, service: String, group: String) -> Bool {
    let item: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrAccount as String: key,
      kSecAttrService as String: service,
      kSecAttrAccessGroup as String: group,
    ]
    let content: [String: Any] = [
      kSecAttrAccessible as String: kSecAttrAccessibleWhenUnlockedThisDeviceOnly,
      kSecValueData as String: value,
    ]
    let status = SecItemAdd(item.merging(content) { $1 } as CFDictionary, nil)
    if status == errSecDuplicateItem {
      return SecItemUpdate(item as CFDictionary, content as CFDictionary) == errSecSuccess
    }
    return status == errSecSuccess
  }

  private nonisolated static func localDaemonToken(_ environment: [String: String]) -> String {
    if let token = environment["TM_DAEMON_TOKEN"] {
      return token.trimmingCharacters(in: .whitespacesAndNewlines)
    }
    guard let stateDirectory = environment["TM_HOME"] else { return "" }
    let url = URL(fileURLWithPath: stateDirectory).appendingPathComponent("serve-token")
    guard let raw = try? String(contentsOf: url, encoding: .utf8) else { return "" }
    return raw.trimmingCharacters(in: .whitespacesAndNewlines)
  }
}
