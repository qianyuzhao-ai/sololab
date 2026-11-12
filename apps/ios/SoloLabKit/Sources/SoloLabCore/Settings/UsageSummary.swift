import Foundation
import SoloLabProtocol

/// 用量页的计算：时间范围、汇总、按天趋势、费用格式。照 apps/web/src/lib/usage.ts。
/// 服务端按上海时间（UTC+8）算「哪一天」，这里也一样。
public enum UsageSummary {
    public enum Period: String, CaseIterable, Sendable {
        case today, week, month, custom

        public var label: String {
            switch self {
            case .today: "今天"
            case .week: "本周"
            case .month: "本月"
            case .custom: "自定义"
            }
        }
    }

    static var shanghai: Calendar {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = TimeZone(identifier: "Asia/Shanghai")!
        c.firstWeekday = 2 // 周一开始
        return c
    }

    /// yyyy-MM-dd，上海时间。
    public static func day(_ date: Date) -> String {
        let c = shanghai.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", c.year!, c.month!, c.day!)
    }

    public static func date(_ day: String) -> Date? {
        let parts = day.split(separator: "-").compactMap { Int($0) }
        guard parts.count == 3 else { return nil }
        return shanghai.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2]))
    }

    /// 今天 / 本周（从周一起）/ 本月（从 1 号起）到今天。
    public static func range(_ period: Period, now: Date = .now) -> (from: String, to: String) {
        let c = shanghai
        let start: Date = switch period {
        case .week: c.dateInterval(of: .weekOfYear, for: now)?.start ?? now
        case .month: c.dateInterval(of: .month, for: now)?.start ?? now
        default: now
        }
        return (day(start), day(now))
    }

    public struct Totals: Equatable, Sendable {
        public var input = 0, output = 0, tokens = 0, cacheRead = 0, cacheWrite = 0, reasoning = 0
        public var calls = 0, missing = 0, estimated = 0, unpriced = 0
    }

    public struct Money: Equatable, Sendable {
        public let currency: Currency
        public let nanos: Int

        public init(currency: Currency, nanos: Int) {
            self.currency = currency
            self.nanos = nanos
        }
    }

    public struct Group: Equatable, Sendable, Identifiable {
        public let id: String
        public let name: String
        public let tokens: Int
        public let money: [Money]
    }

    public struct Result: Equatable, Sendable {
        public var total = Totals()
        public var money: [Money] = []
        /// 按天的 token 数，按日期排好。
        public var days: [(day: String, tokens: Int)] = []
        public var byAgent: [Group] = []
        public var byModel: [Group] = []

        public static func == (a: Result, b: Result) -> Bool {
            a.total == b.total && a.money == b.money && a.days.map(\.day) == b.days.map(\.day)
                && a.days.map(\.tokens) == b.days.map(\.tokens) && a.byAgent == b.byAgent && a.byModel == b.byModel
        }
    }

    public static func summarize(_ rows: [UsageRow]) -> Result {
        var r = Result()
        var money: [Currency: Int] = [:]
        var days: [String: Int] = [:]
        var agents: [String: (name: String, tokens: Int, money: [Currency: Int])] = [:]
        var models: [String: (name: String, tokens: Int, money: [Currency: Int])] = [:]
        for row in rows {
            r.total.input += row.inputTokens
            r.total.output += row.outputTokens
            r.total.tokens += row.totalTokens
            r.total.cacheRead += row.cacheReadTokens
            r.total.cacheWrite += row.cacheWriteTokens
            r.total.reasoning += row.reasoningTokens
            r.total.calls += row.calls
            r.total.missing += row.missingUsage
            r.total.estimated += row.estimated
            r.total.unpriced += row.unpriced
            // 整行都没定价的不算钱（跟 Mac 一样）
            let priced = row.currency != nil && row.calls > row.unpriced
            if priced, let currency = row.currency { money[currency, default: 0] += row.costNanos }
            days[row.day, default: 0] += row.totalTokens
            func add(_ map: inout [String: (name: String, tokens: Int, money: [Currency: Int])], _ key: String, _ name: String) {
                var entry = map[key] ?? (name, 0, [:])
                entry.tokens += row.totalTokens
                if priced, let currency = row.currency { entry.money[currency, default: 0] += row.costNanos }
                map[key] = entry
            }
            add(&agents, row.agentId, row.agentName)
            add(&models, "\(row.providerId)::\(row.model)", "\(row.model)（\(row.providerName)）")
        }
        func sortedMoney(_ m: [Currency: Int]) -> [Money] {
            m.map { Money(currency: $0.key, nanos: $0.value) }.sorted { $0.currency.rawValue < $1.currency.rawValue }
        }
        func groups(_ m: [String: (name: String, tokens: Int, money: [Currency: Int])]) -> [Group] {
            m.map { Group(id: $0.key, name: $0.value.name, tokens: $0.value.tokens, money: sortedMoney($0.value.money)) }
                .sorted { ($0.tokens, $0.name) > ($1.tokens, $1.name) }
        }
        r.money = sortedMoney(money)
        r.days = days.sorted { $0.key < $1.key }.map { ($0.key, $0.value) }
        r.byAgent = groups(agents)
        r.byModel = groups(models)
        return r
    }

    /// 从开始到结束每一天都有一个点，没调用的天是 0（图表上不会断）。
    public static func dailyTrend(from: String, to: String, days: [(day: String, tokens: Int)]) -> [(day: String, tokens: Int)] {
        guard var at = date(from), let end = date(to) else { return [] }
        let values = Dictionary(days.map { ($0.day, $0.tokens) }, uniquingKeysWith: +)
        var out: [(String, Int)] = []
        while at <= end && out.count < 400 {
            let d = day(at)
            out.append((d, values[d] ?? 0))
            at = shanghai.date(byAdding: .day, value: 1, to: at)!
        }
        return out
    }

    /// 费用：纳单位 → 「USD 1.23」。太小的显示 <0.000001。
    public static func formatCost(_ nanos: Int, _ currency: Currency) -> String {
        if nanos > 0 && nanos < 1000 { return "\(currency.rawValue) <0.000001" }
        let value = Double(nanos) / 1e9
        let f = NumberFormatter()
        f.numberStyle = .decimal
        f.minimumFractionDigits = 2
        f.maximumFractionDigits = 6
        f.locale = Locale(identifier: "zh_CN")
        return "\(currency.rawValue) \(f.string(from: NSNumber(value: value)) ?? String(value))"
    }

    /// token 数：12,345。
    public static func formatCount(_ n: Int) -> String {
        n.formatted(.number.locale(Locale(identifier: "zh_CN")))
    }
}
