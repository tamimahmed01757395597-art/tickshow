import { Tabs } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { fetchAssignedEvents } from "@/lib/organizer";
import { useOrganizer } from "@/providers/OrganizerProvider";
import { colors } from "@/components/ui";

export default function TabLayout() {
  const { authorization } = useOrganizer();
  const { data: events } = useQuery({ queryKey: ["assigned-events"], queryFn: fetchAssignedEvents });
  const canScan = events?.some((event) => event.can_scan) ?? false;
  const canSeeStaff = authorization?.role === "organizer";

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.lime,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopColor: colors.line,
          height: 66,
          paddingTop: 7,
          paddingBottom: 8,
        },
        tabBarLabelStyle: { fontSize: 10, fontWeight: "600" },
      }}
    >
      <Tabs.Screen name="index" options={{ title: "Home", tabBarLabel: "Dashboard" }} />
      <Tabs.Screen name="events" options={{ title: "Events", tabBarLabel: "My events" }} />
      <Tabs.Screen name="scanner" options={{ title: "Scan", tabBarLabel: "Scanner", href: canScan ? undefined : null }} />
      <Tabs.Screen name="staff" options={{ title: "Staff", tabBarLabel: "Staff", href: canSeeStaff ? undefined : null }} />
      <Tabs.Screen name="profile" options={{ title: "Profile", tabBarLabel: "Profile" }} />
    </Tabs>
  );
}
