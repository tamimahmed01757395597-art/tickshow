import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View, type PressableProps, type RefreshControlProps, type TextProps, type ViewProps } from "react-native";
import type { ReactElement } from "react";
import { SafeAreaView } from "react-native-safe-area-context";

export const colors = {
  background: "#070907",
  surface: "#111510",
  raised: "#191e17",
  line: "#292f25",
  lime: "#A9DD36",
  text: "#F1F4EB",
  muted: "#9AA194",
  danger: "#F06F69",
  warning: "#E9B85A",
  success: "#A9DD36",
};

export function Screen({
  children,
  scroll = false,
  refreshControl,
  ...props
}: ViewProps & { scroll?: boolean; refreshControl?: ReactElement<RefreshControlProps> }) {
  if (scroll) {
    return (
      <SafeAreaView style={styles.safe} edges={["top", "left", "right"]}>
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          refreshControl={refreshControl}
          {...props}
        >
          {children}
        </ScrollView>
      </SafeAreaView>
    );
  }
  return <SafeAreaView style={[styles.safe, styles.content]} edges={["top", "left", "right"]} {...props}>{children}</SafeAreaView>;
}

export function Title({ children, ...props }: TextProps) {
  return <Text {...props} style={[styles.title, props.style]}>{children}</Text>;
}

export function Body({ children, ...props }: TextProps) {
  return <Text {...props} style={[styles.body, props.style]}>{children}</Text>;
}

export function Eyebrow({ children, ...props }: TextProps) {
  return <Text {...props} style={[styles.eyebrow, props.style]}>{children}</Text>;
}

export function Card({ children, style, ...props }: ViewProps) {
  return <View style={[styles.card, style]} {...props}>{children}</View>;
}

export function Button({
  label,
  variant = "primary",
  busy = false,
  style,
  ...props
}: PressableProps & { label: string; variant?: "primary" | "secondary" | "quiet"; busy?: boolean }) {
  const disabled = props.disabled || busy;
  return (
    <Pressable
      accessibilityRole="button"
      {...props}
      disabled={disabled}
      style={(state) => {
        const { pressed } = state;
        const externalStyle = typeof style === "function" ? style(state) : style;
        return [
          styles.button,
          variant === "primary" && styles.buttonPrimary,
          variant === "secondary" && styles.buttonSecondary,
          variant === "quiet" && styles.buttonQuiet,
          disabled && styles.buttonDisabled,
          pressed && !disabled && styles.buttonPressed,
          externalStyle,
        ];
      }}
    >
      {busy ? <ActivityIndicator color={variant === "primary" ? colors.background : colors.text} /> : (
        <Text style={[styles.buttonText, variant !== "primary" && styles.buttonSecondaryText]}>{label}</Text>
      )}
    </Pressable>
  );
}

export function EmptyState({ title, message }: { title: string; message: string }) {
  return (
    <Card>
      <Title style={styles.emptyTitle}>{title}</Title>
      <Body style={styles.muted}>{message}</Body>
    </Card>
  );
}

export const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { flexGrow: 1, paddingHorizontal: 20, paddingTop: 16, paddingBottom: 28, gap: 18 },
  title: { color: colors.text, fontSize: 28, lineHeight: 34, fontWeight: "700", letterSpacing: -0.5 },
  body: { color: colors.text, fontSize: 15, lineHeight: 22 },
  eyebrow: { color: colors.lime, fontSize: 11, fontWeight: "700", letterSpacing: 1.4, textTransform: "uppercase" },
  card: { padding: 17, backgroundColor: colors.surface, borderRadius: 18, borderWidth: 1, borderColor: colors.line, gap: 10 },
  muted: { color: colors.muted },
  button: { minHeight: 50, borderRadius: 13, paddingHorizontal: 18, alignItems: "center", justifyContent: "center" },
  buttonPrimary: { backgroundColor: colors.lime },
  buttonSecondary: { backgroundColor: colors.raised, borderWidth: 1, borderColor: colors.line },
  buttonQuiet: { backgroundColor: "transparent" },
  buttonText: { color: colors.background, fontSize: 15, fontWeight: "700" },
  buttonSecondaryText: { color: colors.text },
  buttonDisabled: { opacity: 0.55 },
  buttonPressed: { opacity: 0.8, transform: [{ scale: 0.99 }] },
  emptyTitle: { fontSize: 18, lineHeight: 24 },
});
