import Foundation
import SoloLabCore
import SoloLabProtocol
import Testing

@Suite("用量汇总")
struct UsageSummaryTests {
    func row(day: String, agent: String = "a", model: String = "m", tokens: Int, calls: Int = 1, unpriced: Int = 0,
             currency: Currency? = .usd, nanos: Int = 0) -> UsageRow {
        UsageRow(day: day, agentId: agent, agentName: agent.uppercased(), providerId: "p", providerName: "P", model: model,
                 inputTokens: tokens / 2, outputTokens: tokens / 2, totalTokens: tokens, cacheReadTokens: 0, cacheWriteTokens: 0,
                 reasoningTokens: 0, calls: calls, missingUsage: 0, missingDetails: 0, estimated: 0, unpriced: unpriced,
                 currency: currency, costNanos: nanos)
    }

    @Test("时间范围按上海时间：本周从周一、本月从 1 号")
    func range() {
        // 2026-11-12 是周四；UTC 17:00 已经是上海的 11-13 凌晨 1 点
        let now = ISO8601DateFormatter().date(from: "2026-11-12T17:00:00Z")!
        #expect(UsageSummary.range(.today, now: now) == ("2026-11-13", "2026-11-13"))
        #expect(UsageSummary.range(.week, now: now) == ("2026-11-09", "2026-11-13"))
        #expect(UsageSummary.range(.month, now: now) == ("2026-11-01", "2026-11-13"))
    }

    @Test("汇总：token 加起来，没定价的不算钱，按 agent 和模型分组")
    func summarize() {
        let r = UsageSummary.summarize([
            row(day: "2026-11-02", agent: "a", tokens: 100, nanos: 2_000_000_000),
            row(day: "2026-11-01", agent: "b", model: "x", tokens: 300, nanos: 1_000_000_000),
            row(day: "2026-11-02", agent: "b", tokens: 50, calls: 1, unpriced: 1, nanos: 9),
        ])
        #expect(r.total.tokens == 450)
        #expect(r.total.unpriced == 1)
        #expect(r.money == [.init(currency: .usd, nanos: 3_000_000_000)])
        #expect(r.days.map(\.day) == ["2026-11-01", "2026-11-02"])
        #expect(r.byAgent.map(\.id) == ["b", "a"])
        #expect(r.byAgent.first?.tokens == 350)
        #expect(r.byModel.first?.name == "x（P）")
    }

    @Test("按天趋势：没调用的天补 0")
    func trend() {
        let t = UsageSummary.dailyTrend(from: "2026-11-01", to: "2026-11-03", days: [("2026-11-02", 7)])
        #expect(t.map(\.day) == ["2026-11-01", "2026-11-02", "2026-11-03"])
        #expect(t.map(\.tokens) == [0, 7, 0])
    }

    @Test("费用格式")
    func cost() {
        #expect(UsageSummary.formatCost(1_234_500_000, .usd) == "USD 1.2345")
        #expect(UsageSummary.formatCost(2_000_000_000, .cny) == "CNY 2.00")
        #expect(UsageSummary.formatCost(5, .usd) == "USD <0.000001")
    }
}
