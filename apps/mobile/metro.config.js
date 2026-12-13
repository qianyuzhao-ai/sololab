const { resolve } = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");

const projectRoot = __dirname;
const monorepoRoot = resolve(projectRoot, "../..");

const config = getDefaultConfig(projectRoot);

// 让 Metro 能直接监听并打包 workspace 里的 @sololab/remote-protocol 与 @sololab/agent-protocol 源码。
config.watchFolders = [monorepoRoot];
config.resolver.nodeModulesPaths = [
  resolve(projectRoot, "node_modules"),
  resolve(monorepoRoot, "node_modules"),
];

module.exports = config;
