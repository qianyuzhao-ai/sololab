import Charts
import SoloLabCore
import SoloLabProtocol
import SwiftUI

/// 设置 → 用量：一段时间内的 token 和费用，按天的趋势，按 agent、按模型分开看。对应 Mac 的用量页。
/// 费用是估算值，以厂商账单为准。
struct UsageView: View {
    @Environment(AppModel.self) private var model
    @State private var period = UsageSummary.Period.month
    @State private var from = Date.now
    @State private var to = Date.now
    @State private var agentId = ""
    @State private var model_ = ""
    @State private var rows: [UsageRow] = []
    @State private var loading = false
    @State private var error: String?

    private var range: (from: String, to: String) {
        period == .custom ? (UsageSummary.day(min(from, to)), UsageSummary.day(max(from, to))) : UsageSummary.range(period)
    }

    private var filtered: [UsageRow] {
        rows.filter { (agentId.isEmpty || $0.agentId == agentId) && (model_.isEmpty || "\($0.providerId)::\($0.model)" == model_) }
    }

    var body: some View {
        let summary = UsageSummary.summarize(filtered)
        let r = range
        List {
            Section {
                Picker("时间范围", selection: $period) {
                    ForEach(UsageSummary.Period.allCases, id: \.self) { Text($0.label).tag($0) }
                }
                .pickerStyle(.segmented)
                .listRowBackground(Color.clear)
                .listRowInsets(EdgeInsets())
            }
            Section {
                if period == .custom {
                    DatePicker("开始日期", selection: $from, displayedComponents: .date)
                    DatePicker("结束日期", selection: $to, displayedComponents: .date)
                }
                Picker("Agent", selection: $agentId) {
                    Text("全部").tag("")
                    ForEach(agentOptions, id: \.0) { Text($0.1).tag($0.0) }
                }
                Picker("模型", selection: $model_) {
                    Text("全部").tag("")
                    ForEach(modelOptions, id: \.0) { Text($0.1).tag($0.0) }
                }
            }

            if let error {
                Section { Text(error).foregroundStyle(Color(.statusFailed)) }
            }

            Section {
                LabeledContent("总 token", value: UsageSummary.formatCount(summary.total.tokens))
                LabeledContent("输入", value: UsageSummary.formatCount(summary.total.input))
                LabeledContent("输出", value: UsageSummary.formatCount(summary.total.output))
                LabeledContent("模型调用", value: "\(summary.total.calls) 次")
                if summary.money.isEmpty {
                    LabeledContent("费用", value: summary.total.calls == 0 ? "暂无调用" : "尚无可计价调用")
                } else {
                    ForEach(summary.money, id: \.currency) { m in
                        LabeledContent("费用", value: UsageSummary.formatCost(m.nanos, m.currency))
                    }
                }
            } header: {
                Text(loading ? "正在读取用量…" : "\(r.from) 到 \(r.to)")
            } footer: {
                VStack(alignment: .leading, spacing: 4) {
                    Text("缓存读取 \(UsageSummary.formatCount(summary.total.cacheRead)) · 缓存写入 \(UsageSummary.formatCount(summary.total.cacheWrite)) · 思考 \(UsageSummary.formatCount(summary.total.reasoning))")
                    if summary.total.unpriced > 0 { Text("\(summary.total.unpriced) 次调用没有价格，没算进费用。") }
                    if summary.total.estimated > 0 { Text("\(summary.total.estimated) 次调用厂商没返回用量，是按字数估的。") }
                    Text("费用为估算值，以厂商账单为准。")
                }
            }

            Section("按天") {
                let trend = UsageSummary.dailyTrend(from: r.from, to: r.to, days: summary.days)
                Chart(trend, id: \.day) { point in
                    BarMark(x: .value("日期", UsageSummary.date(point.day) ?? .now, unit: .day),
                            y: .value("token", point.tokens))
                        .foregroundStyle(Color.accentColor)
                }
                .chartYAxis { AxisMarks(format: IntegerFormatStyle<Int>().notation(.compactName)) }
                .frame(height: 180)
                .padding(.vertical, 8)
            }

            if !summary.byAgent.isEmpty {
                Section("按 agent") {
                    ForEach(summary.byAgent) { GroupRow(group: $0) }
                }
            }
            if !summary.byModel.isEmpty {
                Section("按模型") {
                    ForEach(summary.byModel) { GroupRow(group: $0) }
                }
            }
        }
        .navigationTitle("用量")
        .navigationBarTitleDisplayMode(.inline)
        .task(id: "\(r.from)|\(r.to)") { await load(r) }
        .refreshable { await load(r) }
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                NavigationLink { PricesView() } label: { Text("价格") }
            }
        }
    }

    /// 筛选项：这段时间里出现过的，加上现有的 agent（删掉的 agent 也能筛）。
    private var agentOptions: [(String, String)] {
        var map: [String: String] = [:]
        for row in rows { map[row.agentId] = row.agentName }
        for agent in model.events?.agents ?? [] { map[agent.id] = agent.name }
        return map.sorted { $0.value < $1.value }.map { ($0.key, $0.value) }
    }

    private var modelOptions: [(String, String)] {
        var map: [String: String] = [:]
        for row in rows { map["\(row.providerId)::\(row.model)"] = "\(row.model)（\(row.providerName)）" }
        return map.sorted { $0.value < $1.value }.map { ($0.key, $0.value) }
    }

    private func load(_ r: (from: String, to: String)) async {
        loading = true
        defer { loading = false }
        do throws(APIError) {
            rows = try await model.session.api.usage(UsageQuery(from: r.from, to: r.to)).rows
            error = nil
        } catch {
            self.error = error.message
        }
    }

    private struct GroupRow: View {
        let group: UsageSummary.Group

        var body: some View {
            HStack {
                Text(group.name).lineLimit(1)
                Spacer()
                VStack(alignment: .trailing, spacing: 2) {
                    Text(UsageSummary.formatCount(group.tokens)).monospacedDigit()
                    ForEach(group.money, id: \.currency) { m in
                        Text(UsageSummary.formatCost(m.nanos, m.currency)).font(.caption).foregroundStyle(.secondary)
                    }
                }
            }
        }
    }
}

/// 设置 → 价格：每个模型服务商下各模型的单价（每百万 token）。官方厂商有内置价，中转站要自己填。
struct PricesView: View {
    @Environment(AppModel.self) private var model
    @State private var providers: [ProviderView] = []
    @State private var providerId = ""
    @State private var prices: [ModelPrice] = []
    @State private var editing: ModelPrice?
    @State private var adding = false
    @State private var error: String?

    private var provider: ProviderView? { providers.first { $0.id == providerId } }

    var body: some View {
        List {
            Section {
                Picker("模型服务商", selection: $providerId) {
                    ForEach(providers, id: \.id) { Text($0.name).tag($0.id) }
                }
            } footer: {
                Text("单价按每百万 token 算。官方厂商有内置价格；中转站没有公开价格，要自己填。没价格的模型只记 token，不算钱。")
            }
            if let error { Section { Text(error).foregroundStyle(Color(.statusFailed)) } }
            Section("当前价格") {
                if prices.isEmpty { Text("还没有价格。").foregroundStyle(.secondary) }
                ForEach(prices, id: \.model) { price in
                    Button { editing = price } label: { PriceRow(price: price) }
                        .buttonStyle(.plain)
                        .swipeActions {
                            if price.source == "user" {
                                Button("恢复默认") { Task { await reset(price.model) } }
                            }
                        }
                }
                Button { adding = true } label: { Label("给一个模型填价格", systemImage: "plus") }
                    .disabled(provider == nil)
            }
        }
        .navigationTitle("价格")
        .navigationBarTitleDisplayMode(.inline)
        .task {
            providers = (try? await model.session.api.providers()) ?? []
            if providerId.isEmpty { providerId = providers.first(where: \.isDefault)?.id ?? providers.first?.id ?? "" }
        }
        .task(id: providerId) { await load() }
        .sheet(item: $editing, onDismiss: { Task { await load() } }) { price in
            PriceEditor(providerId: providerId, models: provider?.models ?? [], initial: price)
        }
        .sheet(isPresented: $adding, onDismiss: { Task { await load() } }) {
            PriceEditor(providerId: providerId, models: provider?.models ?? [], initial: nil)
        }
    }

    private func load() async {
        guard !providerId.isEmpty else { return }
        do throws(APIError) {
            prices = try await model.session.api.prices(providerId: providerId)
            error = nil
        } catch {
            self.error = error.message
        }
    }

    private func reset(_ model_: String) async {
        do throws(APIError) {
            try await model.session.api.resetPrice(providerId: providerId, model: model_)
            await load()
        } catch {
            self.error = error.message
        }
    }

    private struct PriceRow: View {
        let price: ModelPrice

        var body: some View {
            VStack(alignment: .leading, spacing: 2) {
                HStack {
                    Text(price.model).font(.body.monospaced()).lineLimit(1)
                    Spacer()
                    Text(price.source == "user" ? "手动配置" : "官方价格").font(.caption).foregroundStyle(.secondary)
                }
                Text("\(price.currency.rawValue) 输入 \(fmt(price.input)) · 输出 \(fmt(price.output))"
                     + (price.cacheRead.map { " · 缓存读取 \(fmt($0))" } ?? ""))
                    .font(.footnote).foregroundStyle(.secondary)
                if !price.note.isEmpty { Text(price.note).font(.caption).foregroundStyle(.tertiary) }
            }
            .contentShape(.rect)
        }

        private func fmt(_ v: Double) -> String { v.formatted(.number.precision(.fractionLength(0...4))) }
    }
}

extension ModelPrice: @retroactive Identifiable {
    public var id: String { model }
}

/// 改 / 填一个模型的单价。
private struct PriceEditor: View {
    let providerId: String
    let models: [String]
    let initial: ModelPrice?
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var modelName = ""
    @State private var currency = Currency.usd
    @State private var input = ""
    @State private var output = ""
    @State private var cacheRead = ""
    @State private var cacheWrite = ""
    @State private var error: String?
    @State private var saving = false

    var body: some View {
        NavigationStack {
            Form {
                Section("模型") {
                    if let initial {
                        Text(initial.model).font(.body.monospaced())
                    } else {
                        TextField("输入模型完整名称", text: $modelName)
                            .textInputAutocapitalization(.never).autocorrectionDisabled()
                        if !models.isEmpty {
                            Menu("从模型列表里选") {
                                ForEach(models, id: \.self) { m in Button(m) { modelName = m } }
                            }
                        }
                    }
                }
                Section {
                    Picker("计价币种", selection: $currency) {
                        Text("USD 美元").tag(Currency.usd)
                        Text("CNY 人民币").tag(Currency.cny)
                    }
                    field("输入单价", $input)
                    field("输出单价", $output)
                    field("缓存读取单价", $cacheRead, placeholder: "留空按输入单价")
                    field("缓存写入单价", $cacheWrite, placeholder: "留空按输入单价")
                } header: { Text("每百万 token") } footer: {
                    if let error { Text(error).foregroundStyle(Color(.statusFailed)) }
                }
            }
            .navigationTitle(initial == nil ? "填价格" : "编辑模型单价")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("取消") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(saving ? "正在保存…" : "保存") { Task { await save() } }.disabled(saving)
                }
            }
            .onAppear {
                guard let initial else { return }
                modelName = initial.model
                currency = initial.currency
                input = String(initial.input)
                output = String(initial.output)
                cacheRead = initial.cacheRead.map { String($0) } ?? ""
                cacheWrite = initial.cacheWrite.map { String($0) } ?? ""
            }
        }
    }

    private func field(_ label: String, _ text: Binding<String>, placeholder: String = "必填") -> some View {
        LabeledContent(label) {
            TextField(placeholder, text: text).keyboardType(.decimalPad).multilineTextAlignment(.trailing)
        }
    }

    private func save() async {
        func num(_ s: String) -> Double? { Double(s.trimmingCharacters(in: .whitespaces)).flatMap { $0 >= 0 ? $0 : nil } }
        let name = modelName.trimmingCharacters(in: .whitespaces)
        guard !name.isEmpty, let i = num(input), let o = num(output) else {
            error = "请输入非负单价，输入和输出单价必填。"
            return
        }
        let cr = cacheRead.trimmingCharacters(in: .whitespaces).isEmpty ? nil : num(cacheRead)
        let cw = cacheWrite.trimmingCharacters(in: .whitespaces).isEmpty ? nil : num(cacheWrite)
        saving = true
        defer { saving = false }
        do throws(APIError) {
            _ = try await model.session.api.savePrice(providerId: providerId, SaveModelPrice(
                model: name, currency: currency, input: i, output: o, cacheRead: cr, cacheWrite: cw))
            dismiss()
        } catch {
            self.error = error.message
        }
    }
}
