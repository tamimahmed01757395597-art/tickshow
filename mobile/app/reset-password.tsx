import { useState } from "react";
import { useEffect } from "react";
import { Text, TextInput } from "react-native";
import { Link } from "expo-router";
import * as Linking from "expo-linking";
import { Button, Card, Screen, Title, Body, colors } from "@/components/ui";
import { useOrganizer } from "@/providers/OrganizerProvider";
import { supabase } from "@/lib/supabase";

export default function ResetPasswordScreen() {
  const { sendPasswordReset, updatePassword, session } = useOrganizer();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    const acceptRecovery = async (url: string) => {
      const queryString = url.split("?")[1]?.split("#")[0] ?? "";
      const fragmentString = url.split("#")[1] ?? "";
      const query = new URLSearchParams(queryString);
      const fragment = new URLSearchParams(fragmentString);
      const value = (key: string) => query.get(key) ?? fragment.get(key);
      const tokenHash = value("token_hash");
      const accessToken = value("access_token");
      const refreshToken = value("refresh_token");
      try {
        if (tokenHash) {
          await supabase.auth.verifyOtp({ token_hash: tokenHash, type: "recovery" });
        } else if (accessToken && refreshToken) {
          await supabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
        }
        if (active && (tokenHash || accessToken)) setMessage("Recovery link verified. Choose a new password.");
      } catch {
        if (active) setMessage("This recovery link is invalid or has expired. Request a new one.");
      }
    };
    void Linking.getInitialURL().then((url) => {
      if (url) void acceptRecovery(url);
    });
    const subscription = Linking.addEventListener("url", ({ url }) => void acceptRecovery(url));
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);

  const submit = async () => {
    setBusy(true);
    try {
      if (session) {
        await updatePassword(password);
        setMessage("Password updated. Return to the app to continue.");
      } else {
        await sendPasswordReset(email);
        setMessage("If the account exists, a secure password reset link has been sent.");
      }
    } catch {
      setMessage("The password request could not be completed. Check your details and retry.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen style={{ justifyContent: "center" }}>
      <Card>
        <Title>{session ? "Choose a new password" : "Reset password"}</Title>
        <Body style={{ color: colors.muted }}>
          {session ? "Use a strong password for your TickShow account." : "We’ll send a secure recovery link to the email address on your account."}
        </Body>
        {!session ? (
          <TextInput value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" placeholder="Email address" placeholderTextColor="#71796d" style={inputStyle} />
        ) : (
          <TextInput value={password} onChangeText={setPassword} secureTextEntry placeholder="New password" placeholderTextColor="#71796d" style={inputStyle} />
        )}
        {!!message && <Text style={{ color: colors.lime }}>{message}</Text>}
        <Button label={session ? "Update password" : "Send recovery link"} busy={busy} disabled={session ? password.length < 8 : !email} onPress={submit} />
        <Link href="/login" style={{ color: colors.muted, textAlign: "center" }}>Back to sign in</Link>
      </Card>
    </Screen>
  );
}

const inputStyle = {
  color: colors.text, backgroundColor: colors.raised, borderColor: colors.line, borderWidth: 1,
  borderRadius: 11, minHeight: 48, paddingHorizontal: 13,
};
