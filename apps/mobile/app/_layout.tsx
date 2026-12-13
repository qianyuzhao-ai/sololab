/**
 * Expo Router 根布局：挂载 iOS 原生 UINavigationController 导航栈（支持大标题折叠与材质毛玻璃），
 * 并根据钥匙串中的配对状态自动在「配对页」与「主工作台」之间切换。
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Stack, useRouter, useSegments } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import {
  attachNotificationResponseListeners,
  type NotificationSessionRoute,
} from "../src/lib/push-notifications.ts";
import { RemoteProvider, useRemote } from "../src/lib/remote-client.tsx";
import { iosColors } from "../src/theme/ios-colors.ts";

function NavigationGate() {
  const { state, controller } = useRemote();
  const segments = useSegments();
  const router = useRouter();
  const pendingNotificationRouteRef = useRef<NotificationSessionRoute | null>(null);

  const openNotificationRoute = useCallback(
    (route: NotificationSessionRoute) => {
      const qs = new URLSearchParams();
      if (route.cwd) qs.set("cwd", route.cwd);
      if (route.presetId) qs.set("presetId", route.presetId);
      const query = qs.toString();
      const target = `/session/${encodeURIComponent(route.sessionId)}${query ? `?${query}` : ""}`;
      router.push(target);
    },
    [router],
  );

  useEffect(() => {
    const detach = attachNotificationResponseListeners({
      onPermissionQuickResolved: (requestId) => {
        controller.markPermissionQuickResolved(requestId);
      },
      onNavigateToSession: (route) => {
        if (state.phase === "loading") {
          pendingNotificationRouteRef.current = route;
          return;
        }
        if (state.phase === "unpaired") return;
        openNotificationRoute(route);
      },
    });
    return detach;
  }, [controller, openNotificationRoute, state.phase]);

  useEffect(() => {
    if (state.phase === "loading") return;
    const inPairRoute = segments[0] === "pair";
    if (state.phase === "unpaired" && !inPairRoute) {
      pendingNotificationRouteRef.current = null;
      router.replace("/pair");
      return;
    }
    if (state.phase !== "unpaired" && inPairRoute) {
      router.replace("/");
    }
    if (state.phase !== "unpaired" && pendingNotificationRouteRef.current) {
      const route = pendingNotificationRouteRef.current;
      pendingNotificationRouteRef.current = null;
      openNotificationRoute(route);
    }
  }, [openNotificationRoute, router, segments, state.phase]);

  if (state.phase === "loading") {
    return (
      <View style={styles.loadingScreen}>
        <ActivityIndicator size="small" />
      </View>
    );
  }

  return (
    <Stack
      screenOptions={{
        headerBlurEffect: "systemMaterial",
        headerTransparent: false,
        headerShadowVisible: false,
        headerBackButtonDisplayMode: "minimal",
        contentStyle: {
          backgroundColor: iosColors.groupedBackground,
        },
      }}
    >
      <Stack.Screen
        name="index"
        options={{
          title: state.hostName || "SoloLab",
          headerLargeTitle: true,
          headerLargeTitleShadowVisible: false,
        }}
      />
      <Stack.Screen
        name="session/[sessionId]"
        options={{
          title: "会话",
          headerLargeTitle: false,
        }}
      />
      <Stack.Screen
        name="connection"
        options={{
          title: "连接与设备",
          presentation: "formSheet",
          sheetGrabberVisible: true,
        }}
      />
      <Stack.Screen
        name="pair"
        options={{
          title: "配对 Mac",
          headerShown: false,
          gestureEnabled: false,
        }}
      />
    </Stack>
  );
}

export default function RootLayout() {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            retry: 1,
          },
        },
      }),
  );

  return (
    <QueryClientProvider client={queryClient}>
      <RemoteProvider>
        <StatusBar style="auto" />
        <NavigationGate />
      </RemoteProvider>
    </QueryClientProvider>
  );
}

const styles = StyleSheet.create({
  loadingScreen: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: iosColors.groupedBackground,
  },
});
