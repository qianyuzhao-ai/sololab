import SoloLabCore
import SoloLabProtocol
import SwiftUI

/// 任务状态的小标签：运行中、等待回答、完成、失败、已取消。颜色用 token 的状态色。对应 Mac 的 StatusChip。
struct StatusChip: View {
    let status: TaskStatus

    var body: some View {
        Text(TaskPresentation.statusText(status))
            .font(.caption.weight(.medium))
            .foregroundStyle(color)
            .padding(.horizontal, 8)
            .padding(.vertical, 3)
            .background(color.opacity(0.12), in: .capsule)
    }

    private var color: Color {
        switch status {
        case .running: Color(.statusRunning)
        case .needsInput: Color(.statusWaiting)
        case .done: Color(.statusDone)
        case .failed: Color(.statusFailed)
        default: .secondary
        }
    }
}

#Preview {
    VStack(alignment: .leading) {
        ForEach([TaskStatus.pending, .running, .needsInput, .done, .failed, .cancelled], id: \.self) {
            StatusChip(status: $0)
        }
    }
    .padding()
}
