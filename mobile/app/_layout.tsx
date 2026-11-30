import { useEffect } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { Stack, usePathname, useRouter } from "expo-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { OrganizerProvider, useOrganizer } from "@/providers/OrganizerProvider";
import { colors } from "@/components/ui";

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 20_000, refetchOnReconnect: true } },
});

function NavigationGuard() {
  const { session, authorizationState, loading } = useOrganizer();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (loading || pathname === "/reset-password") return;
    if (!session) {
      if (pathname !== "/login") router.replace("/login");
      return;
    }
    if (authorizationState === "unauthorized") {
      if (pathname !== "/unauthorized") router.replace("/unauthorized");
      return;
    }
    if (authorizationState === "authorized" && (pathname === "/login" || pathname === "/unauthorized" || pathname === "/")) {
      router.replace("/(tabs)");
    }
  }, [authorizationState, loading, pathname, router, session]);

  if (loading) {
    return <View style={guardStyles.container}><ActivityIndicator color={colors.lime} size="large" /></View>;
  }
  return null;
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <OrganizerProvider>
          <StatusBar style="light" />
          <NavigationGuard />
          <Stack
            screenOptions={{
              headerShown: false,
              contentStyle: { backgroundColor: colors.background },
              animation: "fade",
            }}
          >
            <Stack.Screen name="index" />
            <Stack.Screen name="login" />
            <Stack.Screen name="unauthorized" />
            <Stack.Screen name="reset-password" />
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="events/[id]" />
          </Stack>
        </OrganizerProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}

const guardStyles = StyleSheet.create({
  container: { flex: 1, justifyContent: "center", alignItems: "center", backgroundColor: colors.background },
});
