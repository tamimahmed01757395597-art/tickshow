import { Redirect } from "expo-router";
import { useOrganizer } from "@/providers/OrganizerProvider";
import { Screen, Body, Button, colors } from "@/components/ui";
import { ActivityIndicator } from "react-native";

export default function Index() {
  const { session, authorizationState, loading, refreshAuthorization, signOut, error } = useOrganizer();
  if (loading || authorizationState === "checking") {
    return <Screen style={{ justifyContent: "center", alignItems: "center" }}><ActivityIndicator color={colors.lime} /></Screen>;
  }
  if (!session) return <Redirect href="/login" />;
  if (authorizationState === "unauthorized") return <Redirect href="/unauthorized" />;
  if (authorizationState === "error") {
    return (
      <Screen style={{ justifyContent: "center" }}>
        <Body style={{ color: colors.muted }}>{error ?? "Access verification is temporarily unavailable."}</Body>
        <Button label="Retry access check" onPress={() => void refreshAuthorization()} />
        <Button label="Sign out" variant="secondary" onPress={() => void signOut()} />
      </Screen>
    );
  }
  return <Redirect href="/(tabs)" />;
}
