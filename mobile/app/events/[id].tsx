import { ActivityIndicator, Pressable, RefreshControl, Text, View } from "react-native";
import { useState } from "react";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Card, Eyebrow, Screen, Title, Body, colors } from "@/components/ui";
import { fetchEventSummary, fetchScanHistory, readableError } from "@/lib/organizer";

export default function EventDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [historyFilter, setHistoryFilter] = useState("all");
  const router = useRouter();
  const client = useQueryClient();
  const summaryQuery = useQuery({ queryKey: ["event-summary", id], queryFn: () => fetchEventSummary(id), enabled: Boolean(id) });
  const historyQuery = useQuery({ queryKey: ["scan-history", id], queryFn: () => fetchScanHistory(id), enabled: Boolean(id) });
  const event = summaryQuery.data;
  const attendance = event?.tickets_sold ? Math.round((event.tickets_checked_in / event.tickets_sold) * 100) : 0;
  const visibleHistory = (historyQuery.data ?? []).filter((item) =>
    historyFilter === "all" || item.result === historyFilter,
  );
  const refresh = () => Promise.all([
    client.invalidateQueries({ queryKey: ["event-summary", id] }),
    client.invalidateQueries({ queryKey: ["scan-history", id] }),
  ]);

  return (
    <Screen scroll refreshControl={<RefreshControl refreshing={summaryQuery.isRefetching} onRefresh={() => void refresh()} tintColor={colors.lime} />}>
      <Eyebrow>EVENT OPERATIONS</Eyebrow>
      {summaryQuery.isLoading && <ActivityIndicator color={colors.lime} />}
      {summaryQuery.isError && <Card><Title style={{ fontSize: 20 }}>Event unavailable</Title><Body style={{ color: colors.muted }}>{readableError(summaryQuery.error)}</Body><Button label="Go back" variant="secondary" onPress={() => router.back()} /></Card>}
      {event && (
        <>
          <Title>{event.title}</Title>
          <Body style={{ color: colors.muted }}>{new Date(event.starts_at).toLocaleString()} · {event.venue_name || "Venue to be announced"}</Body>
          <Card>
            <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
              <Text style={{ color: colors.muted }}>Attendance</Text>
              <Text style={{ color: colors.lime, fontWeight: "700" }}>{attendance}%</Text>
            </View>
            <View style={{ height: 8, borderRadius: 8, backgroundColor: colors.raised, overflow: "hidden" }}>
              <View style={{ width: `${attendance}%`, height: "100%", backgroundColor: colors.lime }} />
            </View>
            <Text style={{ color: colors.text }}>{event.tickets_checked_in} of {event.tickets_sold} sold tickets checked in</Text>
          </Card>
          <View style={{ flexDirection: "row", gap: 10 }}>
            <Stat label="Sold" value={event.tickets_sold} />
            <Stat label="Valid remaining" value={event.tickets_valid} />
            <Stat label="Checked in" value={event.tickets_checked_in} />
          </View>
          {event.can_scan && <Button label="Scan tickets" onPress={() => router.push("/(tabs)/scanner")} />}
          {event.can_manage_staff && <Button label="Manage event staff" variant="secondary" onPress={() => router.push("/(tabs)/staff")} />}
          <Card>
            <Title style={{ fontSize: 18 }}>Recent check-ins</Title>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 7 }}>
              {[
                ["all", "All"],
                ["success", "Successful"],
                ["already_checked_in", "Already used"],
                ["invalid", "Invalid"],
                ["payment_not_valid", "Payment"],
                ["revoked", "Revoked"],
              ].map(([value, label]) => (
                <Pressable
                  key={value}
                  onPress={() => setHistoryFilter(value)}
                  style={{ borderRadius: 16, paddingHorizontal: 10, paddingVertical: 7, backgroundColor: historyFilter === value ? colors.lime : colors.raised }}
                >
                  <Text style={{ color: historyFilter === value ? colors.background : colors.muted, fontSize: 11, fontWeight: "600" }}>{label}</Text>
                </Pressable>
              ))}
            </View>
            {historyQuery.isLoading && <ActivityIndicator color={colors.lime} />}
            {historyQuery.isError && <Body style={{ color: colors.muted }}>{readableError(historyQuery.error)}</Body>}
            {!historyQuery.isLoading && !visibleHistory.length && <Body style={{ color: colors.muted }}>No scans in this category.</Body>}
            {visibleHistory.slice(0, 20).map((item, index) => (
              <View key={`${item.ticket_number}-${item.scanned_at}-${index}`} style={{ borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 10, gap: 3 }}>
                <Text style={{ color: item.result === "success" ? colors.lime : colors.warning, fontSize: 11, fontWeight: "700" }}>{historyLabel(item.result)}</Text>
                {item.ticket_number ? <Text style={{ color: colors.text, fontWeight: "600" }}>Ticket {item.ticket_number}</Text> : null}
                <Text style={{ color: colors.muted, fontSize: 12 }}>{item.scanner_name} · {new Date(item.scanned_at).toLocaleString()}</Text>
              </View>
            ))}
          </Card>
        </>
      )}
    </Screen>
  );
}

function historyLabel(result: string) {
  const labels: Record<string, string> = {
    success: "SUCCESS",
    already_checked_in: "ALREADY CHECKED IN",
    invalid: "INVALID",
    wrong_event: "WRONG EVENT",
    payment_not_valid: "PAYMENT NOT VALID",
    revoked: "REVOKED",
  };
  return labels[result] ?? result.toUpperCase();
}

function Stat({ label, value }: { label: string; value: number }) {
  return <Card style={{ flex: 1, padding: 12 }}><Text style={{ color: colors.muted, fontSize: 11 }}>{label}</Text><Text style={{ color: colors.text, fontSize: 22, fontWeight: "700" }}>{value}</Text></Card>;
}
