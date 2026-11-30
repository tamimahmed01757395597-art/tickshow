import { useState } from "react";
import { Text, View } from "react-native";
import { Button, Eyebrow, Screen, Title, Body, colors } from "@/components/ui";
import { useOrganizer } from "@/providers/OrganizerProvider";

export default function UnauthorizedScreen() {
  const { refreshAuthorization, signOut, error } = useOrganizer();
  const [checking, setChecking] = useState(false);
  const check = async () => {
    setChecking(true);
    await refreshAuthorization();
    setChecking(false);
  };

  return (
    <Screen style={{ justifyContent: "center" }}>
      <View style={{ gap: 14 }}>
        <Eyebrow>ACCESS CONTROL</Eyebrow>
        <Title>Organizer access needed</Title>
        <Body style={{ color: colors.muted }}>
          Your account does not have access to TickShow Organizer. Contact TickShow administration to request access.
        </Body>
        {!!error && <Text style={{ color: colors.warning }}>{error}</Text>}
        <Button label="Check access again" busy={checking} onPress={check} />
        <Button label="Sign out" variant="secondary" onPress={() => void signOut()} />
      </View>
    </Screen>
  );
}
