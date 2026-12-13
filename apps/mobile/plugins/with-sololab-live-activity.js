/**
 * SoloLab iOS 灵动岛与锁屏实时活动（ActivityKit Widget Extension）Expo Config Plugin。
 *
 * 在执行 `expo prebuild --platform ios` 或 `expo run:ios --device` 时自动完成三件事：
 * 1. 给主 App `Info.plist` 开启 `NSSupportsLiveActivities`、`NSSupportsLiveActivitiesFrequentUpdates` 与后台远程通知；
 * 2. 给主 App `Entitlements.plist` 声明 `aps-environment` 推送权限；
 * 3. 在 `ios/SoloLabLiveActivity/` 写入 SwiftUI 灵动岛组件并在 `.xcodeproj` 中自动挂载 `SoloLabLiveActivityExtension` 扩展 Target。
 */
const fs = require("node:fs");
const path = require("node:path");
const {
  withDangerousMod,
  withEntitlementsPlist,
  withInfoPlist,
  withXcodeProject,
} = require("expo/config-plugins");

const EXTENSION_FOLDER = "SoloLabLiveActivity";
const EXTENSION_TARGET_NAME = "SoloLabLiveActivityExtension";

const WIDGET_INFO_PLIST = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key>
  <string>$(DEVELOPMENT_LANGUAGE)</string>
  <key>CFBundleDisplayName</key>
  <string>SoloLab Live Activity</string>
  <key>CFBundleExecutable</key>
  <string>$(EXECUTABLE_NAME)</string>
  <key>CFBundleIdentifier</key>
  <string>$(PRODUCT_BUNDLE_IDENTIFIER)</string>
  <key>CFBundleInfoDictionaryVersion</key>
  <string>6.0</string>
  <key>CFBundleName</key>
  <string>$(PRODUCT_NAME)</string>
  <key>CFBundlePackageType</key>
  <string>$(PRODUCT_BUNDLE_PACKAGE_TYPE)</string>
  <key>CFBundleShortVersionString</key>
  <string>$(MARKETING_VERSION)</string>
  <key>CFBundleVersion</key>
  <string>$(CURRENT_PROJECT_VERSION)</string>
  <key>NSExtension</key>
  <dict>
    <key>NSExtensionPointIdentifier</key>
    <string>com.apple.widgetkit-extension</string>
  </dict>
</dict>
</plist>
`;

function withLiveActivityInfoPlist(config) {
  return withInfoPlist(config, (mod) => {
    mod.modResults.NSSupportsLiveActivities = true;
    mod.modResults.NSSupportsLiveActivitiesFrequentUpdates = true;
    const bgModes = Array.isArray(mod.modResults.UIBackgroundModes)
      ? mod.modResults.UIBackgroundModes
      : [];
    if (!bgModes.includes("remote-notification")) {
      bgModes.push("remote-notification");
    }
    mod.modResults.UIBackgroundModes = bgModes;
    return mod;
  });
}

function withLiveActivityEntitlements(config) {
  return withEntitlementsPlist(config, (mod) => {
    if (!mod.modResults["aps-environment"]) {
      mod.modResults["aps-environment"] = "development";
    }
    return mod;
  });
}

function withLiveActivityExtensionFiles(config) {
  return withDangerousMod(config, [
    "ios",
    async (mod) => {
      const projectRoot = mod.modRequest.projectRoot;
      const platformRoot = mod.modRequest.platformProjectRoot;
      const extDir = path.join(platformRoot, EXTENSION_FOLDER);
      fs.mkdirSync(extDir, { recursive: true });

      const attributesSrc = path.join(
        projectRoot,
        "modules",
        "sololab-live-activity",
        "ios",
        "SoloLabTaskAttributes.swift",
      );
      const widgetSrc = path.join(
        projectRoot,
        "plugins",
        "live-activity",
        "SoloLabLiveActivityWidget.swift",
      );

      fs.copyFileSync(attributesSrc, path.join(extDir, "SoloLabTaskAttributes.swift"));
      fs.copyFileSync(widgetSrc, path.join(extDir, "SoloLabLiveActivityWidget.swift"));
      fs.writeFileSync(
        path.join(extDir, `${EXTENSION_FOLDER}-Info.plist`),
        WIDGET_INFO_PLIST,
        "utf8",
      );
      return mod;
    },
  ]);
}

function readMainDevelopmentTeam(pbxProject) {
  const configs = pbxProject.pbxXCBuildConfigurationSection();
  for (const [key, entry] of Object.entries(configs)) {
    if (key.endsWith("_comment") || !entry || typeof entry !== "object") continue;
    const team = entry.buildSettings?.DEVELOPMENT_TEAM;
    if (team) return team;
  }
  return undefined;
}

function withLiveActivityXcodeTarget(config) {
  return withXcodeProject(config, (mod) => {
    const pbxProject = mod.modResults;
    if (pbxProject.pbxTargetByName(EXTENSION_TARGET_NAME)) {
      return mod;
    }

    const objects = pbxProject.hash.project.objects;
    objects.PBXTargetDependency = objects.PBXTargetDependency || {};
    objects.PBXContainerItemProxy = objects.PBXContainerItemProxy || {};
    objects.PBXCopyFilesBuildPhase = objects.PBXCopyFilesBuildPhase || {};

    const mainGroupId = pbxProject.getFirstProject().firstProject.mainGroup;
    if (!pbxProject.pbxGroupByName("Products")) {
      const productsGroup = pbxProject.addPbxGroup([], "Products", undefined, '"<group>"');
      pbxProject.addToPbxGroup(productsGroup.uuid, mainGroupId);
    }

    const sourceFiles = ["SoloLabTaskAttributes.swift", "SoloLabLiveActivityWidget.swift"];
    const extGroup = pbxProject.addPbxGroup(
      [...sourceFiles, `${EXTENSION_FOLDER}-Info.plist`],
      EXTENSION_FOLDER,
      EXTENSION_FOLDER,
    );
    pbxProject.addToPbxGroup(extGroup.uuid, mainGroupId);

    const baseBundleId = mod.ios?.bundleIdentifier || "com.sololab.mobile";
    const extensionBundleId = `${baseBundleId}.live-activity`;
    const target = pbxProject.addTarget(
      EXTENSION_TARGET_NAME,
      "app_extension",
      EXTENSION_FOLDER,
      extensionBundleId,
    );

    pbxProject.addBuildPhase(sourceFiles, "PBXSourcesBuildPhase", "Sources", target.uuid);
    pbxProject.addBuildPhase(
      ["SwiftUI.framework", "WidgetKit.framework"],
      "PBXFrameworksBuildPhase",
      "Frameworks",
      target.uuid,
    );

    const devTeam = readMainDevelopmentTeam(pbxProject);
    const marketingVersion = mod.version || "0.1.0";
    const configListId = target.pbxNativeTarget.buildConfigurationList;
    const configLists = pbxProject.pbxXCConfigurationList();
    const buildConfigs = pbxProject.pbxXCBuildConfigurationSection();
    const targetConfigs = configLists?.[configListId]?.buildConfigurations ?? [];

    for (const ref of targetConfigs) {
      const cfg = buildConfigs[ref.value];
      if (!cfg?.buildSettings) continue;
      cfg.buildSettings.IPHONEOS_DEPLOYMENT_TARGET = "16.2";
      cfg.buildSettings.SWIFT_VERSION = "5.0";
      cfg.buildSettings.TARGETED_DEVICE_FAMILY = '"1,2"';
      cfg.buildSettings.CODE_SIGN_STYLE = "Automatic";
      cfg.buildSettings.CURRENT_PROJECT_VERSION = "1";
      cfg.buildSettings.MARKETING_VERSION = `"${marketingVersion}"`;
      cfg.buildSettings.GENERATE_INFOPLIST_FILE = "NO";
      if (devTeam) {
        cfg.buildSettings.DEVELOPMENT_TEAM = devTeam;
      }
    }

    return mod;
  });
}

module.exports = function withSoloLabLiveActivity(config) {
  let next = withLiveActivityInfoPlist(config);
  next = withLiveActivityEntitlements(next);
  next = withLiveActivityExtensionFiles(next);
  next = withLiveActivityXcodeTarget(next);
  return next;
};
