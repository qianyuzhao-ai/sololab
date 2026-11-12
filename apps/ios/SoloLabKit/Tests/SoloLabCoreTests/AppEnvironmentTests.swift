import Foundation
import SoloLabCore
import Testing

@Suite("读取 App 环境")
struct AppEnvironmentTests {
    @Test("本地配置能读出来")
    func local() throws {
        let env = try AppEnvironment(infoDictionary: [
            "SoloLabEnvironment": "本地",
            "SoloLabAPIBase": "http://localhost:8787",
        ])
        #expect(env.name == "本地")
        #expect(env.apiBase.absoluteString == "http://localhost:8787")
    }

    @Test("漏了地址要报错")
    func missing() {
        #expect(throws: AppEnvironment.LoadError.missing("SoloLabAPIBase")) {
            try AppEnvironment(infoDictionary: ["SoloLabEnvironment": "本地"])
        }
    }

    @Test("xcconfig 没挂上时，地址会是原样的变量名，要报错", arguments: ["$(API_BASE)", "localhost:8787", "ftp://x"])
    func badURL(raw: String) {
        #expect(throws: AppEnvironment.LoadError.self) {
            try AppEnvironment(infoDictionary: ["SoloLabEnvironment": "本地", "SoloLabAPIBase": raw])
        }
    }
}
