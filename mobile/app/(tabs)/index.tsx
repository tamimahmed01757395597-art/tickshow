import { useCallback } from "react";
import { ActivityIndicator, RefreshControl, Text, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Animated, { FadeInDown } from "react-native-reanimated";
import { Button, Card, Eyebrow, Screen, Title, Body, colors } from "@/components/ui";
import { fetchAssignedEvents, readableError } from "@/lib/organizer";
import { useOrganizer } from "@/providers/OrganizerProvider";

export default function DashboardScreen() {
  const { authorization } = useOrganizer();
  const router = useRouter();
  const client = useQueryClient();
  const events = useQuery({ queryKey: ["assigned-events"], queryFn: fetchAssignedEvents, refetchInterval: 30_000 });
  useFocusEffect(useCallback(() => {
    void client.invalidateQueries({ queryKey: ["assigned-events"] });
  }, [client]));

  const refresh = () => client.invalidateQueries({ queryKey: ["assigned-events"] });
  const rows = events.data ?? [];
  const ticketsSold = rows.reduce((total, event) => total + event.tickets_sold, 0);
  const checkedIn = rows.reduce((total, event) => total + event.tickets_checked_in, 0);
  const remaining = Math.max(0, ticketsSold - checkedIn);
  const attendance = ticketsSold ? Math.round((checkedIn / ticketsSold) * 100) : 0;
  const upcoming = rows.filter((event) => new Date(event.ends_at).getTime() >= Date.now()).slice(0, 3);

  return (
    <Screen scroll refreshControl={<RefreshControl refreshing={events.isRefetching} onRefresh={refresh} tintColor={colors.lime} />}>
      <View style={{ gap: 7 }}>
        <Eyebrow>{authorization?.role === "scanner" ? "SCANNER WORKSPACE" : "EVENT OPERATIONS"}</Eyebrow>
        <Title>Good to see you</Title>
        <Body style={{ color: colors.muted }}>Your assigned events, at a glance.</Body>
      </View>

      {events.isLoading ? <ActivityIndicator color={colors.lime} /> : null}
      {events.isError && (
        <Card>
          <Body>{readableError(events.error)}</Body>
          <Button label="Try again" variant="secondary" onPress={() => void events.refetch()} />
        </Card>
      )}
      {!events.isLoading && !events.isError && rows.length === 0 && (
        <Card><Title style={{ fontSize: 19 }}>No assigned events</Title><Body style={{ color: colors.muted }}>Ask a TickShow administrator to assign an event to your account.</Body></Card>
      )}

      {rows.length > 0 && (
        <>
          <View style={{ flexDirection: "row", gap: 10 }}>
            <MetricCard label="Assigned events" value={String(rows.length)} />
            <MetricCard label="Tickets sold" value={String(ticketsSold)} />
          </View>
          <View style={{ flexDirection: "row", gap: 10 }}>
            <MetricCard label="Checked in" value={String(checkedIn)} />
            <MetricCard label="Remaining" value={String(remaining)} detail={`${attendance}% attendance`} />
          </View>
          <View style={{ gap: 12 }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
              <Title style={{ fontSize: 20 }}>Your next events</Title>
              <Text onPress={() => router.push("/(tabs)/events")} style={{ color: colors.lime, fontWeight: "600" }}>See all</Text>
            </View>
            {upcoming.map((event) => (
              <Animated.View key={event.event_id} entering={FadeInDown.duration(240)}>
                <Card style={{ gap: 9 }}>
                  <Eyebrow>{event.status.replaceAll("_", " ")}</Eyebrow>
                  <Title style={{ fontSize: 19, lineHeight: 25 }}>{event.title}</Title>
                  <Body style={{ color: colors.muted }}>{formatDate(event.starts_at)} · {event.venue_name || "Venue to be announced"}</Body>
                  <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                    <Text style={{ color: colors.text }}>{event.tickets_sold} sold</Text>
                    <Text style={{ color: colors.lime }}>{event.tickets_checked_in} checked in</Text>
                  </View>
                  <Button
                    label="Event details"
                    variant="secondary"
                    onPress={() => router.push({ pathname: "/(tabs)/event/[id]", params: { id: event.event_id } })}
                  />
                </Card>
              </Animated.View>
            ))}
          </View>
          {rows.some((event) => event.can_scan) && (
            <Button label="Open ticket scanner" onPress={() => router.push("/(tabs)/scanner")} />
          )}
        </>
      )}
    </Screen>
  );
}

function MetricCard({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <Card style={{ flex: 1, minHeight: 110, justifyContent: "space-between", gap: 7 }}>
      <Text style={{ color: colors.muted, fontSize: 12 }}>{label}</Text>
      <Text style={{ color: colors.text, fontSize: 28, fontWeight: "700" }}>{value}</Text>
      {detail ? <Text style={{ color: colors.lime, fontSize: 11 }}>{detail}</Text> : null}
    </Card>
  );
}

export function formatDate(value: string) {
  return new Date(value).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}
