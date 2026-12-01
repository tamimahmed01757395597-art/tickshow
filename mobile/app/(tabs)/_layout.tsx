import { useMemo } from "react";
import { PanResponder, View } from "react-native";
import { Tabs, usePathname, useRouter, type Href } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { fetchAssignedEvents } from "@/lib/organizer";
import { useOrganizer } from "@/providers/OrganizerProvider";
import { colors } from "@/components/ui";

type SwipeRoute = { key: string; path: string; href: Href };

export default function TabLayout() {
  const { authorization } = useOrganizer();
  const { data: events } = useQuery({ queryKey: ["assigned-events"], queryFn: fetchAssignedEvents });
  const canScan = events?.some((event) => event.can_scan) ?? false;
  const canSeeStaff = authorization?.role === "organizer";
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const router = useRouter();
  const tabBarStyle = {
    backgroundColor: colors.surface,
    borderTopColor: colors.line,
    height: 66 + insets.bottom,
    paddingTop: 7,
    paddingBottom: Math.max(insets.bottom, 8),
  };
  const swipeRoutes = useMemo(() => {
    const routes: SwipeRoute[] = [
      { key: "index", path: "/(tabs)", href: "/(tabs)" },
      { key: "events", path: "/(tabs)/events", href: "/(tabs)/events" },
    ];
    if (canScan) routes.push({ key: "scanner", path: "/(tabs)/scanner", href: "/(tabs)/scanner" });
    if (canSeeStaff) routes.push({ key: "staff", path: "/(tabs)/staff", href: "/(tabs)/staff" });
    routes.push({ key: "profile", path: "/(tabs)/profile", href: "/(tabs)/profile" });
    return routes;
  }, [canScan, canSeeStaff]);
  const swipeResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponderCapture: (_, gesture) =>
          !pathname.endsWith("/scanner") &&
          Math.abs(gesture.dx) > 24 &&
          Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.4,
        onPanResponderRelease: (_, gesture) => {
          if (Math.abs(gesture.dx) < 70 || Math.abs(gesture.dx) <= Math.abs(gesture.dy) * 1.4) return;
          const currentPath = pathname.replace(/\/+$/, "") || "/(tabs)";
          const currentIndex = swipeRoutes.findIndex((route) => {
            if (route.key === "index") return currentPath === "/" || currentPath === "/(tabs)";
            if (route.key === "events") {
              return currentPath.endsWith("/events") || /\/event\/[^/]+$/.test(currentPath);
            }
            return currentPath.endsWith(`/${route.key}`);
          });
          if (currentIndex < 0) return;
          const nextIndex = currentIndex + (gesture.dx < 0 ? 1 : -1);
          const nextRoute = swipeRoutes[nextIndex];
          if (nextRoute) router.navigate(nextRoute.href);
        },
      }),
    [pathname, router, swipeRoutes],
  );

  return (
    <View style={{ flex: 1 }} {...swipeResponder.panHandlers}>
      <Tabs
        screenOptions={({ route }) => ({
          headerShown: false,
          tabBarActiveTintColor: colors.lime,
          tabBarInactiveTintColor: colors.muted,
          animation: "shift",
          transitionSpec: { animation: "timing", config: { duration: 240 } },
          tabBarStyle: route.name === "scanner" ? { display: "none" } : tabBarStyle,
          tabBarLabelStyle: { fontSize: 10, fontWeight: "600" },
        })}
      >
        <Tabs.Screen
          name="index"
          options={{
            title: "Dashboard",
            tabBarLabel: "Dashboard",
            tabBarIcon: ({ color, size }) => <Ionicons name="grid-outline" color={color} size={size} />,
          }}
        />
        <Tabs.Screen
          name="events"
          options={{
            title: "My events",
            tabBarLabel: "My events",
            tabBarIcon: ({ color, size }) => <Ionicons name="calendar-outline" color={color} size={size} />,
          }}
        />
        <Tabs.Screen
          name="scanner"
          options={{
            title: "Scanner",
            tabBarLabel: "Scanner",
            tabBarIcon: ({ color, size }) => <Ionicons name="qr-code-outline" color={color} size={size} />,
            href: canScan ? undefined : null,
          }}
        />
        <Tabs.Screen
          name="staff"
          options={{
            title: "Staff",
            tabBarLabel: "Staff",
            tabBarIcon: ({ color, size }) => <Ionicons name="people-outline" color={color} size={size} />,
            href: canSeeStaff ? undefined : null,
          }}
        />
        <Tabs.Screen
          name="profile"
          options={{
            title: "Profile",
            tabBarLabel: "Profile",
            tabBarIcon: ({ color, size }) => <Ionicons name="person-circle-outline" color={color} size={size} />,
          }}
        />
        <Tabs.Screen name="event/[id]" options={{ href: null }} />
      </Tabs>
    </View>
  );
}
