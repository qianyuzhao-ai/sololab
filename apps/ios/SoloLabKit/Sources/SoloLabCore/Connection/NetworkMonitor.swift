import Network

/// 网络从断到通时通知一声，连接就不用傻等退避时间，马上重连。
public final class NetworkMonitor: @unchecked Sendable {
    private let monitor = NWPathMonitor()
    private var wasSatisfied = true

    public init() {}

    public func start(onRestore: @escaping @MainActor @Sendable () -> Void) {
        monitor.pathUpdateHandler = { [weak self] path in
            guard let self else { return }
            let ok = path.status == .satisfied
            defer { self.wasSatisfied = ok }
            if ok && !self.wasSatisfied {
                Task { @MainActor in onRestore() }
            }
        }
        monitor.start(queue: .main)
    }

    deinit { monitor.cancel() }
}
