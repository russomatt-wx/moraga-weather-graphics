import WidgetKit
import SwiftUI

// Home Screen widget for Diablo Labs. The Widget Extension target is
// DiabloLabsWidget, bundle id com.diablolabs.weather.widget. It reads the
// same public feed as the existing Scriptable widget, and follows the town
// chosen in the app through the App Group group.com.diablolabs.weather.

struct ConditionsEntry: TimelineEntry {
    let date: Date
    let place: String
    let temp: String
    let condition: String
    let highLow: String
    let alert: String
}

struct Provider: TimelineProvider {
    func placeholder(in context: Context) -> ConditionsEntry {
        ConditionsEntry(date: Date(), place: "Moraga", temp: "—", condition: "Loading", highLow: "", alert: "")
    }

    func getSnapshot(in context: Context, completion: @escaping (ConditionsEntry) -> Void) {
        fetch(completion: completion)
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<ConditionsEntry>) -> Void) {
        fetch { entry in
            let next = Calendar.current.date(byAdding: .minute, value: 20, to: Date()) ?? Date().addingTimeInterval(1200)
            completion(Timeline(entries: [entry], policy: .after(next)))
        }
    }

    private func fetch(completion: @escaping (ConditionsEntry) -> Void) {
        let townId = WidgetStore.townId()
        guard let url = URL(string: "https://raw.githubusercontent.com/russomatt-wx/moraga-weather-graphics/widget-data/\(townId).json") else {
            completion(ConditionsEntry(date: Date(), place: "Moraga", temp: "—", condition: "Open the app to refresh", highLow: "", alert: "No connection"))
            return
        }
        URLSession.shared.dataTask(with: url) { data, _, _ in
            guard let data = data,
                  let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
                completion(ConditionsEntry(date: Date(), place: "Moraga", temp: "—", condition: "Open the app to refresh", highLow: "", alert: "No connection"))
                return
            }
            let current = json["current"] as? [String: Any] ?? [:]
            let alerts = json["alerts"] as? [[String: Any]] ?? []
            completion(ConditionsEntry(
                date: Date(),
                place: json["name"] as? String ?? "Moraga",
                temp: WidgetStore.degrees(current["temp"]),
                condition: current["condition"] as? String ?? "—",
                highLow: "H \(WidgetStore.plain(current["high"]))  L \(WidgetStore.plain(current["low"]))",
                alert: (alerts.first?["title"] as? String) ?? "No NWS alerts"
            ))
        }.resume()
    }
}

enum WidgetStore {
    static let suiteName = "group.com.diablolabs.weather"
    static let townKey = "dwl.townId"

    static func townId() -> String {
        let grouped = UserDefaults(suiteName: suiteName)?.string(forKey: townKey)
        if let grouped, !grouped.isEmpty { return grouped }
        return "moraga"
    }

    static func degrees(_ value: Any?) -> String {
        let text = plain(value)
        return text == "—" ? "—" : "\(text)°"
    }

    static func plain(_ value: Any?) -> String {
        if let i = value as? Int { return "\(i)" }
        if let d = value as? Double { return "\(Int(d.rounded()))" }
        if let n = value as? NSNumber { return "\(n.intValue)" }
        if let s = value as? String, !s.isEmpty { return s }
        return "—"
    }
}

struct DiabloLabsWidgetView: View {
    var entry: ConditionsEntry

    var body: some View {
        let content = VStack(alignment: .leading, spacing: 4) {
            Text(entry.place).font(.caption).foregroundColor(Color(red: 0.24, green: 0.90, blue: 1.0))
            Text(entry.temp).font(.largeTitle).bold().foregroundColor(.white)
            Text(entry.condition).font(.subheadline).foregroundColor(.white).lineLimit(2)
            Text(entry.highLow).font(.caption).foregroundColor(.gray)
            Text(entry.alert).font(.caption2).foregroundColor(Color(red: 0.96, green: 0.73, blue: 0.29)).lineLimit(2)
            Spacer(minLength: 0)
        }
        .padding()
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)

        if #available(iOSApplicationExtension 17.0, *) {
            content.containerBackground(for: .widget) {
                Color(red: 0.01, green: 0.10, blue: 0.19)
            }
        } else {
            content.background(Color(red: 0.01, green: 0.10, blue: 0.19))
        }
    }
}

@main
struct DiabloLabsWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "DiabloLabsWidget", provider: Provider()) { entry in
            DiabloLabsWidgetView(entry: entry)
        }
        .configurationDisplayName("Diablo Labs")
        .description("Current conditions and NWS alerts for your town.")
        .supportedFamilies([.systemSmall, .systemMedium])
    }
}
