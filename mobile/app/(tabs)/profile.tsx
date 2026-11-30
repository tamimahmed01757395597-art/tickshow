import { useState } from "react";
import { Alert, Text } from "react-native";
import { Button, Card, Eyebrow, Screen, Title, Body, colors } from "@/components/ui";
import { useOrganizer } from "@/providers/OrganizerProvider";

export default function ProfileScreen() {
  const { session, authorization, refreshAuthorization, signOut } = useOrganizer();
  const [checking, setChecking] = useState(false);
  const check = async () => {
    setChecking(true);
    await refreshAuthorization();
    setChecking(false);
  };
  return (
    <Screen scroll>
      <Eyebrow>ACCOUNT</Eyebrow>
      <Title>Your profile</Title>
      <Card>
        <Text style={{ color: colors.muted, fontSize: 12 }}>SIGNED IN AS</Text>
        <Body>{session?.user.email ?? "TickShow user"}</Body>
        <Text style={{ color: colors.muted, fontSize: 12, marginTop: 6 }}>APP ROLE</Text>
        <Body>{authorization?.role === "organizer" ? "Organizer / Event manager" : "Scanner staff"}</Body>
      </Card>
      <Card>
        <Title style={{ fontSize: 18 }}>Access check</Title>
        <Body style={{ color: colors.muted }}>Your event permissions are checked again by the server on every protected request.</Body>
        <Button label="Refresh access" variant="secondary" busy={checking} onPress={check} />
      </Card>
      <Button label="Sign out" variant="secondary" onPress={() => void signOut()} />
    </Screen>
  );
}
