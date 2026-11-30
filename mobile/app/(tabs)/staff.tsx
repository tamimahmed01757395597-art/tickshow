import { useMemo, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Card, Eyebrow, Screen, Title, Body, colors } from "@/components/ui";
import {
  fetchAssignedEvents,
  fetchEventStaff,
  inviteEventStaff,
  readableError,
  searchEligibleStaff,
  setEventStaff,
} from "@/lib/organizer";

export default function StaffScreen() {
  const [eventId, setEventId] = useState("");
  const [search, setSearch] = useState("");
  const [message, setMessage] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteNotice, setInviteNotice] = useState("");
  const [inviteError, setInviteError] = useState("");
  const client = useQueryClient();
  const eventsQuery = useQuery({ queryKey: ["assigned-events"], queryFn: fetchAssignedEvents });
  const managedEvents = useMemo(() => (eventsQuery.data ?? []).filter((event) => event.can_manage_staff), [eventsQuery.data]);
  const activeEventId = eventId || managedEvents[0]?.event_id || "";
  const staffQuery = useQuery({
    queryKey: ["event-staff", activeEventId],
    queryFn: () => fetchEventStaff(activeEventId),
    enabled: Boolean(activeEventId),
  });
  const searchQuery = useQuery({
    queryKey: ["eligible-scanners", activeEventId, search],
    queryFn: () => searchEligibleStaff(activeEventId, search),
    enabled: Boolean(activeEventId && search.trim().length >= 2),
  });
  const mutation = useMutation({
    mutationFn: ({ userId, enabled }: { userId: string; enabled: boolean }) => setEventStaff(activeEventId, userId, enabled),
    onSuccess: async () => {
      setMessage("Scanner assignment updated.");
      await Promise.all([
        client.invalidateQueries({ queryKey: ["event-staff", activeEventId] }),
        client.invalidateQueries({ queryKey: ["eligible-scanners", activeEventId] }),
        client.invalidateQueries({ queryKey: ["assigned-events"] }),
      ]);
    },
    onError: () => setMessage("The server could not update this assignment. Check access and try again."),
  });
  const invitationMutation = useMutation({
    mutationFn: (email: string) => inviteEventStaff(activeEventId, email),
    onSuccess: (_result, email) => {
      setInviteNotice(`Invitation sent to ${email}.`);
      setInviteError("");
      setInviteEmail("");
    },
    onError: (error) => {
      setInviteNotice("");
      setInviteError(error instanceof Error ? error.message : "The invitation could not be sent.");
    },
  });

  if (eventsQuery.isLoading) return <Screen style={{ justifyContent: "center" }}><ActivityIndicator color={colors.lime} /></Screen>;
  if (!managedEvents.length) {
    return <Screen style={{ justifyContent: "center" }}><Card><Eyebrow>EVENT TEAM</Eyebrow><Title style={{ fontSize: 22 }}>Staff management is not enabled</Title><Body style={{ color: colors.muted }}>A TickShow administrator must grant manager permission for an assigned event.</Body></Card></Screen>;
  }

  const activeStaffIds = new Set((staffQuery.data ?? []).filter((person) => person.status === "active").map((person) => person.user_id));
  const addable = (searchQuery.data ?? []).filter((person) => !activeStaffIds.has(person.user_id));

  return (
    <Screen scroll>
      <Eyebrow>SCANNER TEAM</Eyebrow>
      <Title>Event staff</Title>
      <Body style={{ color: colors.muted }}>Manage scanners only for events where you have manager permission.</Body>
      {managedEvents.length > 1 && (
        <View style={{ gap: 8 }}>
          {managedEvents.map((event) => (
            <Pressable key={event.event_id} onPress={() => {
              setEventId(event.event_id);
              setSearch("");
              setMessage("");
            }} style={{
              padding: 12, borderRadius: 12,
              backgroundColor: activeEventId === event.event_id ? colors.lime : colors.raised,
            }}>
              <Text style={{ color: activeEventId === event.event_id ? colors.background : colors.text, fontWeight: "600" }}>{event.title}</Text>
            </Pressable>
          ))}
        </View>
      )}
      <Card>
        <Title style={{ fontSize: 18 }}>Invite staff by email</Title>
        <Body style={{ color: colors.muted }}>
          Send a 7-day invitation for {managedEvents.find((event) => event.event_id === activeEventId)?.title ?? "this event"}.
          Accepting it gives scanner access to this event only.
        </Body>
        <TextInput
          value={inviteEmail}
          onChangeText={(value) => {
            setInviteEmail(value);
            setInviteNotice("");
            setInviteError("");
          }}
          placeholder="staff@example.com"
          placeholderTextColor="#71796d"
          autoCapitalize="none"
          autoComplete="email"
          keyboardType="email-address"
          textContentType="emailAddress"
          style={inputStyle}
          accessibilityLabel="Email address for event staff invitation"
        />
        <Button
          label="Send invitation"
          busy={invitationMutation.isPending}
          disabled={!inviteEmail.trim() || invitationMutation.isPending}
          onPress={() => invitationMutation.mutate(inviteEmail.trim())}
        />
        {!!inviteNotice && <Text accessibilityRole="alert" style={{ color: colors.lime }}>{inviteNotice}</Text>}
        {!!inviteError && <Text accessibilityRole="alert" style={{ color: colors.warning }}>{inviteError}</Text>}
      </Card>
      <Card>
        <Title style={{ fontSize: 18 }}>Find an authorized scanner</Title>
        <Body style={{ color: colors.muted }}>You can also assign an existing scanner account that an administrator has already authorized.</Body>
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search name or email"
          placeholderTextColor="#71796d"
          autoCapitalize="none"
          style={inputStyle}
          accessibilityLabel="Search eligible scanner accounts"
        />
        {searchQuery.isFetching && <ActivityIndicator color={colors.lime} />}
        {searchQuery.isError && <Text style={{ color: colors.warning }}>{readableError(searchQuery.error)}</Text>}
        {addable.map((person) => (
          <View key={person.user_id} style={styles.row}>
            <Text style={{ color: colors.text, flex: 1 }}>{person.full_name}</Text>
            <Button label="Assign" busy={mutation.isPending} onPress={() => mutation.mutate({ userId: person.user_id, enabled: true })} />
          </View>
        ))}
      </Card>
      <Card>
        <Title style={{ fontSize: 18 }}>Assigned scanners</Title>
        {staffQuery.isLoading && <ActivityIndicator color={colors.lime} />}
        {staffQuery.isError && <Text style={{ color: colors.warning }}>{readableError(staffQuery.error)}</Text>}
        {!staffQuery.isLoading && !staffQuery.data?.length && <Body style={{ color: colors.muted }}>No scanner staff assigned yet.</Body>}
        {staffQuery.data?.map((person) => (
          <View key={person.user_id} style={styles.row}>
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={{ color: colors.text, fontWeight: "600" }}>{person.full_name}</Text>
              <Text style={{ color: colors.muted, fontSize: 12 }}>{person.permission} · {person.status}</Text>
            </View>
            {person.status === "active" ? (
              <Button label="Remove" variant="secondary" busy={mutation.isPending} onPress={() => mutation.mutate({ userId: person.user_id, enabled: false })} />
            ) : (
              <Button label="Reassign" variant="secondary" busy={mutation.isPending} onPress={() => mutation.mutate({ userId: person.user_id, enabled: true })} />
            )}
          </View>
        ))}
      </Card>
      {!!message && <Text accessibilityRole="alert" style={{ color: colors.lime }}>{message}</Text>}
    </Screen>
  );
}

const inputStyle = {
  color: colors.text, backgroundColor: colors.raised, borderColor: colors.line, borderWidth: 1,
  borderRadius: 11, minHeight: 48, paddingHorizontal: 13,
};
const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: 10, alignItems: "center", borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 12 },
});
