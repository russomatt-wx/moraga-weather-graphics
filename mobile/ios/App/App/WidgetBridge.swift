import Foundation
import WidgetKit

enum WidgetBridge {
    static let suiteName = "group.com.diablolabs.weather"
    static let townKey = "dwl.townId"

    static func saveTown(_ townId: String) {
        let id = townId.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !id.isEmpty else { return }
        UserDefaults(suiteName: suiteName)?.set(id, forKey: townKey)
        WidgetCenter.shared.reloadAllTimelines()
    }

    static func syncFromAppStorage() {
        let stored = UserDefaults.standard.string(forKey: "CapacitorStorage.dwl.townId")
        saveTown(stored?.isEmpty == false ? stored! : "moraga")
    }
}
