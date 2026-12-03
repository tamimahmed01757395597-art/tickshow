import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Image, KeyboardAvoidingView, Platform, Text, TextInput, View } from "react-native";
import { Link } from "expo-router";
import { Button, Card, Eyebrow, Screen, Title, Body, colors } from "@/components/ui";
import { useOrganizer } from "@/providers/OrganizerProvider";

const loginSchema = z.object({
  email: z.string().email("Enter a valid email address."),
  password: z.string().min(1, "Enter your password."),
});
type LoginValues = z.infer<typeof loginSchema>;

export default function LoginScreen() {
  const { signIn, configured, error: configError } = useOrganizer();
  const [error, setError] = useState("");
  const { control, handleSubmit, formState: { errors, isSubmitting } } = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });
  const submit = handleSubmit(async ({ email, password }) => {
    setError("");
    try {
      await signIn(email, password);
    } catch {
      setError("Sign in failed. Check your email and password, then try again.");
    }
  });

  return (
    <Screen scroll>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1, justifyContent: "center", gap: 28 }}>
        <View style={{ gap: 12 }}>
          <Image
            source={require("../assets/logo.png")}
            resizeMode="contain"
            style={{ width: 190, height: 70, marginBottom: 8 }}
            accessibilityLabel="TickShow"
          />
          <Eyebrow>TICKSHOW · EVENT OPERATIONS</Eyebrow>
          <Title style={{ fontSize: 36, lineHeight: 42 }}>Organizer</Title>
          <Body style={{ color: colors.muted }}>The front door for your event team.</Body>
        </View>
        <Card>
          <Text style={{ color: colors.text, fontSize: 19, fontWeight: "700" }}>Sign in</Text>
          <Text style={{ color: colors.muted, lineHeight: 20 }}>Use the existing TickShow account authorized by an administrator.</Text>
          <Text style={{ color: colors.muted, fontSize: 12, marginTop: 4 }}>Email</Text>
          <Controller control={control} name="email" render={({ field }) => (
            <TextInput
              autoCapitalize="none"
              autoComplete="email"
              keyboardType="email-address"
              value={field.value}
              onChangeText={field.onChange}
              onBlur={field.onBlur}
              placeholder="you@example.com"
              placeholderTextColor="#71796d"
              style={inputStyle}
              accessibilityLabel="Email address"
            />
          )} />
          {errors.email && <Text style={{ color: colors.danger }}>{errors.email.message}</Text>}
          <Text style={{ color: colors.muted, fontSize: 12, marginTop: 4 }}>Password</Text>
          <Controller control={control} name="password" render={({ field }) => (
            <TextInput
              secureTextEntry
              autoComplete="current-password"
              value={field.value}
              onChangeText={field.onChange}
              onBlur={field.onBlur}
              placeholder="Password"
              placeholderTextColor="#71796d"
              style={inputStyle}
              accessibilityLabel="Password"
              onSubmitEditing={() => void submit()}
            />
          )} />
          {errors.password && <Text style={{ color: colors.danger }}>{errors.password.message}</Text>}
          {!!error && <Text accessibilityRole="alert" style={{ color: colors.danger }}>{error}</Text>}
          {!configured && <Text style={{ color: colors.warning }}>{configError}</Text>}
          <Button label="Sign in" onPress={() => void submit()} busy={isSubmitting} disabled={!configured} />
          <Link href="/reset-password" asChild>
            <Text style={{ color: colors.lime, textAlign: "center", paddingVertical: 8 }}>Forgot password?</Text>
          </Link>
        </Card>
        <Text style={{ color: colors.muted, textAlign: "center", fontSize: 12, lineHeight: 18 }}>
          Access is granted by TickShow administration. There is no public organizer registration.
        </Text>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const inputStyle = {
  color: colors.text,
  backgroundColor: colors.raised,
  borderColor: colors.line,
  borderWidth: 1,
  borderRadius: 11,
  minHeight: 48,
  paddingHorizontal: 13,
};
