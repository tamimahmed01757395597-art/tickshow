import { useState } from "react";
import { ActivityIndicator, Image, Pressable, RefreshControl, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Card, Eyebrow, Screen, Title, Body, colors } from "@/components/ui";
import { fetchAssignedEvents, readableError, type OrganizerEvent } from "@/lib/organizer";
import { formatDate } from "./index";

type Filter = "all" | "upcoming" | "ongoing" | "completed";

export default function EventsScreen() {
  const [filter, setFilter] = useState<Filter>("all");
  const router = useRouter();
  const client = useQueryClient();
  const query = useQuery({ queryKey: ["assigned-events"], queryFn: fetchAssignedEvents, refetchInterval: 30_000 });
  const now = Date.now();
  const events = (query.data ?? []).filter((event) => matchesFilter(event, filter, now));

  return (
    <Screen scroll refreshControl={<RefreshControl refreshing={query.isRefetching} onRefresh={() => void client.invalidateQueries({ queryKey: ["assigned-events"] })} tintColor={colors.lime} />}>
      <View style={{ gap: 7 }}>
        <Eyebrow>EVENT OPERATIONS</Eyebrow>
        <Title>My events</Title>
        <Body style={{ color: colors.muted }}>Only events assigned to your TickShow account appear here.</Body>
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {(["all", "upcoming", "ongoing", "completed"] as Filter[]).map((option) => (
          <Pressable key={option} onPress={() => setFilter(option)} style={{
            borderRadius: 30, paddingHorizontal: 13, paddingVertical: 9,
            backgroundColor: filter === option ? colors.lime : colors.raised,
          }}>
            <Text style={{ color: filter === option ? colors.background : colors.muted, fontWeight: "600", textTransform: "capitalize" }}>{option}</Text>
          </Pressable>
        ))}
      </View>
      {query.isLoading && <ActivityIndicator color={colors.lime} />}
      {query.isError && <Card><Body>{readableError(query.error)}</Body><Button label="Retry" onPress={() => void query.refetch()} /></Card>}
      {!query.isLoading && !query.isError && events.length === 0 && (
        <Card><Title style={{ fontSize: 19 }}>Nothing in this view</Title><Body style={{ color: colors.muted }}>Your assigned events will show up here.</Body></Card>
      )}
      {events.map((event) => (
        <Pressable
          key={event.event_id}
          onPress={() => router.push({ pathname: "/(tabs)/event/[id]", params: { id: event.event_id } })}
        >
          <Card style={{ padding: 0, overflow: "hidden", gap: 0 }}>
            {event.cover_image_url ? (
              <Image source={{ uri: event.cover_image_url }} style={{ height: 155, width: "100%" }} />
            ) : <View style={{ height: 118, backgroundColor: colors.raised, justifyContent: "flex-end", padding: 16 }}><Eyebrow>TICKSHOW EVENT</Eyebrow></View>}
            <View style={{ padding: 16, gap: 9 }}>
              <Eyebrow>{event.status.replaceAll("_", " ")}</Eyebrow>
              <Title style={{ fontSize: 19, lineHeight: 25 }}>{event.title}</Title>
              <Body style={{ color: colors.muted }}>{formatDate(event.starts_at)}</Body>
              <Body style={{ color: colors.muted }}>{event.venue_name || "Venue to be announced"}{event.venue_address ? ` · ${event.venue_address}` : ""}</Body>
              <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: 2 }}>
                <Text style={{ color: colors.text }}>{event.tickets_sold} sold</Text>
                <Text style={{ color: colors.lime }}>{event.tickets_checked_in} checked in</Text>
              </View>
            </View>
          </Card>
        </Pressable>
      ))}
    </Screen>
  );
}

function matchesFilter(event: OrganizerEvent, filter: Filter, now: number) {
  if (filter === "all") return true;
  if (filter === "ongoing") return new Date(event.starts_at).getTime() <= now && new Date(event.ends_at).getTime() >= now;
  if (filter === "completed") return event.status === "completed" || new Date(event.ends_at).getTime() < now;
  return event.status !== "completed" && new Date(event.starts_at).getTime() > now;
}
