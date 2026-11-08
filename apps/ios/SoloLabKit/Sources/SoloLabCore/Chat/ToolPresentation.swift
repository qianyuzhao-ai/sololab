import SoloLabProtocol

/// 工具在界面上叫什么、摘要怎么写。照 apps/web/src/lib/tool-labels.ts。
public enum ToolPresentation {
    static let names: [String: String] = [
        "current_time": "查时间",
        "list_agents": "查看工作 agent",
        "remember": "保存记忆",
        "recall": "查找记忆",
        "forget": "删除记忆",
        "load_skill": "加载 Skill",
    ]

    /// 显示名：内置工具用中文名；远程 MCP 用服务端给的 displayName；都没有就是原名。
    public static func label(_ part: ToolPart) -> String {
        names[part.toolName] ?? part.displayName ?? part.toolName
    }

    /// 摘要：参数里的字符串和数字，用「、」连起来，最多 40 个字。
    public static func summary(_ input: JSONValue) -> String {
        guard case .object(let dict) = input else { return "" }
        let values: [String] = dict.keys.sorted().compactMap { key in
            switch dict[key] {
            case .string(let s): s.trimmingCharacters(in: .whitespaces).isEmpty ? nil : s
            case .number(let n): n == n.rounded() && abs(n) < 1e15 ? String(Int(n)) : String(n)
            default: nil
            }
        }
        let text = values.joined(separator: "、")
        return text.count > 40 ? String(text.prefix(39)) + "…" : text
    }

    /// 耗时按秒显示，满一分钟后显示分和秒。
    public static func duration(ms: Int) -> String {
        let s = Double(ms) / 1000
        if s < 0.1 { return "<0.1s" }
        if s < 10 { return String(format: "%.1fs", s) }
        if s < 60 { return "\(min(59, Int(s.rounded())))s" }
        let seconds = Int(s)
        return "\(seconds / 60)分\(seconds % 60)秒"
    }
}

/// 委派相关：主 agent 的 delegate 工具、工作 agent 交回结果。照 apps/web/src/pages/chat/task-views.tsx。
public enum TaskPresentation {
    /// delegate 工具的参数和结果里要用的字段。
    public struct Delegate: Equatable, Sendable {
        public let agentId: String?
        public let brief: String?
        public let taskId: String?

        public init(agentId: String?, brief: String?, taskId: String?) {
            self.agentId = agentId
            self.brief = brief
            self.taskId = taskId
        }
    }

    public static func delegate(_ part: ToolPart) -> Delegate? {
        guard part.toolName == "delegate", part.state == .done else { return nil }
        let input = part.input.object
        let output = part.output.object
        return Delegate(
            agentId: input?["agent_id"]?.string,
            brief: input?["brief"]?.string,
            taskId: output?["taskId"]?.string
        )
    }

    /// 工作 agent 调 complete_task / ask_requester：返回标题和正文。
    public static func relay(_ part: ToolPart) -> (title: String, body: String)? {
        guard part.state == .done else { return nil }
        let input = part.input.object
        switch part.toolName {
        case "complete_task": return ("交回结果", input?["result"]?.string ?? "")
        case "ask_requester": return ("提了个问题", input?["question"]?.string ?? "")
        default: return nil
        }
    }

    /// 任务卡片下面那行预览：完成看结果，等回答看问题，失败看原因；去掉 Markdown 符号。
    public static func detail(_ task: TaskView) -> String? {
        let text: String? = switch task.status {
        case .done: task.result
        case .needsInput: task.question
        case .failed: task.error
        default: nil
        }
        guard let text else { return nil }
        return text
            .replacing(/[*#`>_]+/, with: "")
            .replacing(/\s+/, with: " ")
            .trimmingCharacters(in: .whitespaces)
    }

    /// 任务状态的文字，跟 Mac 一样。
    public static func statusText(_ status: TaskStatus) -> String {
        switch status {
        case .pending: "等待开始"
        case .running: "进行中"
        case .needsInput: "等待回答"
        case .done: "已完成"
        case .failed: "失败"
        case .cancelled: "已取消"
        case .unrecognized: "未知状态"
        }
    }

    /// 任务通知（role 是 event）的标题。
    public static func eventTitle(_ event: TaskEventKind) -> String {
        switch event {
        case .done: "完成了任务"
        case .failed: "任务失败了"
        case .needsInput: "有个问题"
        case .unrecognized: "有新消息"
        }
    }
}

/// 回复出错的原因，跟 Mac 的 ERROR_TEXT 一样。
public extension ChatErrorCode {
    var text: String {
        switch self {
        case .unauthorized: "Key 不对或没有权限"
        case .rateLimited: "请求太频繁，稍等再试"
        case .providerError: "模型服务出错了"
        case .unreachable: "连不上模型服务"
        case .noModel: "这个 agent 还没配好模型"
        case .busy: "上一条回复还没完成"
        case .budgetExceeded: "预算限制"
        case .internal: "回复的时候出错了"
        case .unrecognized: "出错了"
        }
    }
}

public extension JSONValue {
    var object: [String: JSONValue]? { if case .object(let o) = self { o } else { nil } }
    var string: String? { if case .string(let s) = self { s } else { nil } }
}
