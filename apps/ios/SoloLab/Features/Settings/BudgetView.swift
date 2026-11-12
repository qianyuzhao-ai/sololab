import SoloLabCore
import SoloLabProtocol
import SwiftUI

/// 一个 agent 的预算：每个任务、每月的 token 和金额上限，加上这个月用了多少。对应 Mac 的预算面板。
/// 空着就是不限制。超出后任务转为失败，回复会提示「预算限制」。
struct BudgetView: View {
    let agentId: String
    @Environment(AppModel.self) private var model
    @State private var budget: BudgetResponse?
    @State private var taskTokens = ""
    @State private var taskAmount = ""
    @State private var monthTokens = ""
    @State private var monthAmount = ""
    @State private var currency = Currency.usd
    @State private var saving = false
    @State private var error: String?
    @State private var saved = false

    var body: some View {
        Form {
            if let budget {
                Section("本月已用") {
                    LabeledContent("token", value: UsageSummary.formatCount(budget.month.tokens))
                    ForEach(budget.month.amounts, id: \.currency) { amount in
                        LabeledContent("费用", value: UsageSummary.formatCost(amount.nanos, amount.currency))
                    }
                    if budget.month.unpriced > 0 {
                        Text("另有 \(budget.month.unpriced) 次调用没有价格，没算进费用。").font(.footnote).foregroundStyle(.secondary)
                    }
                }
            }
            Section {
                Picker("计价币种", selection: $currency) {
                    Text("USD 美元").tag(Currency.usd)
                    Text("CNY 人民币").tag(Currency.cny)
                }
            } footer: {
                Text("金额上限按这个币种算。")
            }
            Section {
                LabeledContent("token") { TextField("无限制", text: $taskTokens).keyboardType(.numberPad).multilineTextAlignment(.trailing) }
                LabeledContent("金额") { TextField("无限制", text: $taskAmount).keyboardType(.decimalPad).multilineTextAlignment(.trailing) }
            } header: { Text("每个任务的上限") } footer: { Text("主 agent 派给它的一个任务最多用这么多，超了任务就失败。") }
            Section {
                LabeledContent("token") { TextField("无限制", text: $monthTokens).keyboardType(.numberPad).multilineTextAlignment(.trailing) }
                LabeledContent("金额") { TextField("无限制", text: $monthAmount).keyboardType(.decimalPad).multilineTextAlignment(.trailing) }
            } header: { Text("每月的上限") } footer: {
                if let error { Text(error).foregroundStyle(Color(.statusFailed)) } else if saved { Text("已保存") } else { Text("留空就是不限制。") }
            }
        }
        .navigationTitle("预算")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .confirmationAction) {
                Button(saving ? "正在保存…" : "保存") { Task { await save() } }.disabled(saving || budget == nil)
            }
        }
        .task { await load() }
    }

    private func fill(_ res: BudgetResponse) {
        budget = res
        currency = res.budget.month.currency
        taskTokens = res.budget.task.tokens.map(String.init) ?? ""
        taskAmount = res.budget.task.amount.map { String($0) } ?? ""
        monthTokens = res.budget.month.tokens.map(String.init) ?? ""
        monthAmount = res.budget.month.amount.map { String($0) } ?? ""
    }

    private func load() async {
        do throws(APIError) {
            fill(try await model.session.api.budget(agentId: agentId))
        } catch {
            self.error = error.message
        }
    }

    /// 空 → nil；填了就必须是非负数，token 必须是整数。
    private func parse() -> AgentBudget? {
        func tokens(_ s: String) -> Int?? {
            let t = s.trimmingCharacters(in: .whitespaces)
            if t.isEmpty { return .some(nil) }
            guard let v = Int(t), v >= 0 else { return nil }
            return .some(v)
        }
        func amount(_ s: String) -> Double?? {
            let t = s.trimmingCharacters(in: .whitespaces)
            if t.isEmpty { return .some(nil) }
            guard let v = Double(t), v >= 0 else { return nil }
            return .some(v)
        }
        guard let tt = tokens(taskTokens), let ta = amount(taskAmount), let mt = tokens(monthTokens), let ma = amount(monthAmount) else {
            return nil
        }
        return AgentBudget(task: BudgetLimit(tokens: tt, amount: ta, currency: currency),
                           month: BudgetLimit(tokens: mt, amount: ma, currency: currency))
    }

    private func save() async {
        guard let body = parse() else {
            error = "上限请填写非负数；token 必须是整数。"
            return
        }
        saving = true
        defer { saving = false }
        do throws(APIError) {
            fill(try await model.session.api.saveBudget(agentId: agentId, body))
            error = nil
            saved = true
        } catch {
            self.error = error.message
        }
    }
}

/// 一个 agent 的长期记忆：它自己用 remember 记下的东西。能看、能删、能清空。对应 Mac 的记忆列表。
struct MemoriesView: View {
    let agentId: String
    @Environment(AppModel.self) private var model
    @State private var memories: [MemoryView] = []
    @State private var nextCursor: Int?
    @State private var loaded = false
    @State private var error: String?
    @State private var confirmClear = false

    var body: some View {
        List {
            if let error { Section { Text(error).foregroundStyle(Color(.statusFailed)) } }
            Section {
                ForEach(memories, id: \.id) { memory in
                    VStack(alignment: .leading, spacing: 4) {
                        Text(memory.content).textSelection(.enabled)
                        HStack(spacing: 6) {
                            Text(Date(timeIntervalSince1970: Double(memory.createdAt) / 1000).formatted(.dateTime.year().month().day()))
                            if !memory.tags.isEmpty { Text(memory.tags.map { "#\($0)" }.joined(separator: " ")) }
                        }
                        .font(.caption).foregroundStyle(.secondary)
                    }
                    .swipeActions {
                        Button("删除", role: .destructive) { Task { await delete(memory.id) } }
                    }
                }
                if let cursor = nextCursor {
                    Button("加载更多记忆") { Task { await load(before: cursor) } }
                }
            } footer: {
                if loaded && memories.isEmpty { Text("它还没记下什么。跟它说「记住……」，它会用 remember 记下来。") }
                else { Text("左滑删除一条。") }
            }
        }
        .navigationTitle("长期记忆")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if !memories.isEmpty {
                ToolbarItem(placement: .primaryAction) { Button("清空", role: .destructive) { confirmClear = true } }
            }
        }
        .confirmationDialog("清空这个 agent 的记忆？", isPresented: $confirmClear, titleVisibility: .visible) {
            Button("清空", role: .destructive) { Task { await delete(nil) } }
        } message: {
            Text("会删除它记下的全部内容，无法恢复。")
        }
        .task { await load(before: nil) }
        .refreshable { await load(before: nil) }
    }

    private func load(before: Int?) async {
        do throws(APIError) {
            let page = try await model.session.api.memories(agentId: agentId, before: before)
            memories = before == nil ? page.memories : memories + page.memories
            nextCursor = page.nextCursor
            error = nil
        } catch {
            self.error = error.message
        }
        loaded = true
    }

    private func delete(_ id: String?) async {
        do throws(APIError) {
            try await model.session.api.deleteMemory(agentId: agentId, id: id)
            if let id { memories.removeAll { $0.id == id } } else { memories = []; nextCursor = nil }
        } catch {
            self.error = error.message
        }
    }
}
