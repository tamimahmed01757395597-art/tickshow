import { Tabs } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";
import { fetchAssignedEvents } from "@/lib/organizer";
import { useOrganizer } from "@/providers/OrganizerProvider";
import { colors } from "@/components/ui";

const tabBarStyle = {
  backgroundColor: colors.surface,
  borderTopColor: colors.line,
  height: 66,
  paddingTop: 7,
  paddingBottom: 8,
};

export default function TabLayout() {
  const { authorization } = useOrganizer();
  const { data: events } = useQuery({ queryKey: ["assigned-events"], queryFn: fetchAssignedEvents });
  const canScan = events?.some((event) => event.can_scan) ?? false;
  const canSeeStaff = authorization?.role === "organizer";

  return (
    <Tabs
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: colors.lime,
        tabBarInactiveTintColor: colors.muted,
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
  );
}
