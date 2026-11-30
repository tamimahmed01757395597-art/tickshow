import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from "expo-camera";
import { useRouter } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Card, Eyebrow, Screen, Title, Body, colors } from "@/components/ui";
import { fetchAssignedEvents, fetchScanHistory, readableError, scanTicket, type ScanResult } from "@/lib/organizer";
import { parseTickShowQr } from "@/lib/ticketQr";

type PresentedResult = ScanResult | { outcome: "invalid_qr" | "technical_error"; event_title: string | null };

const OUTCOMES: Record<string, { title: string; message: string; color: string }> = {
  success: { title: "SUCCESS", message: "Ticket accepted. Check-in is confirmed.", color: colors.success },
  already_checked_in: { title: "ALREADY CHECKED IN", message: "This ticket has already been used.", color: colors.warning },
  invalid: { title: "INVALID TICKET", message: "This ticket could not be verified.", color: colors.danger },
  invalid_qr: { title: "INVALID QR", message: "This code is not a TickShow ticket. Try scanning another code.", color: colors.danger },
  wrong_event: { title: "WRONG EVENT", message: "This ticket does not belong to the selected event.", color: colors.warning },
  payment_not_valid: { title: "PAYMENT NOT VALID", message: "This ticket is not eligible for entry.", color: colors.danger },
  revoked: { title: "REVOKED TICKET", message: "This ticket has been cancelled or revoked.", color: colors.danger },
  unauthorized: { title: "ACCESS DENIED", message: "Your account cannot scan tickets for this event.", color: colors.danger },
  technical_error: { title: "VERIFICATION FAILED", message: "The server could not verify this ticket. Retry when your connection is available.", color: colors.warning },
};

export default function ScannerScreen() {
  const router = useRouter();
  const [permission, requestPermission] = useCameraPermissions();
  const [selectedEventId, setSelectedEventId] = useState("");
  const [torch, setTorch] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<PresentedResult | null>(null);
  const [pendingCode, setPendingCode] = useState<{ ticketId: string; token: string } | null>(null);
  const locked = useRef(false);
  const queryClient = useQueryClient();
  const eventsQuery = useQuery({ queryKey: ["assigned-events"], queryFn: fetchAssignedEvents, refetchInterval: 30_000 });
  const scanEvents = (eventsQuery.data ?? []).filter((event) => event.can_scan);
  const historyQuery = useQuery({
    queryKey: ["scan-history", selectedEventId],
    queryFn: () => fetchScanHistory(selectedEventId),
    enabled: Boolean(selectedEventId),
    refetchInterval: 20_000,
  });

  useEffect(() => {
    if (!selectedEventId && scanEvents.length) setSelectedEventId(scanEvents[0].event_id);
  }, [scanEvents, selectedEventId]);

  const verify = useCallback(async (code: { ticketId: string; token: string }) => {
    if (!selectedEventId) return;
    setBusy(true);
    setPendingCode(code);
    try {
      const answer = await scanTicket(selectedEventId, code.ticketId, code.token);
      setResult(answer);
      if (answer.outcome === "success") {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ["assigned-events"] }),
          queryClient.invalidateQueries({ queryKey: ["event-summary", selectedEventId] }),
          queryClient.invalidateQueries({ queryKey: ["scan-history", selectedEventId] }),
        ]);
      }
    } catch {
      setResult({ outcome: "technical_error", event_title: null });
    } finally {
      setBusy(false);
    }
  }, [queryClient, selectedEventId]);

  const onBarcodeScanned = useCallback((scanned: BarcodeScanningResult) => {
    if (locked.current || busy || result) return;
    locked.current = true;
    const parsed = parseTickShowQr(scanned.data);
    if (!parsed) {
      setResult({ outcome: "invalid_qr", event_title: null });
      return;
    }
    void verify(parsed);
  }, [busy, result, verify]);

  const releaseScanner = () => {
    locked.current = false;
    setResult(null);
    setPendingCode(null);
  };

  const retry = () => {
    if (!pendingCode || busy) return;
    locked.current = true;
    setResult(null);
    void verify(pendingCode);
  };

  const currentEvent = scanEvents.find((event) => event.event_id === selectedEventId);

  if (!permission) return <Screen style={{ justifyContent: "center" }}><ActivityIndicator color={colors.lime} /></Screen>;
  if (!permission.granted) {
    return (
      <Screen style={{ justifyContent: "center" }}>
        <Card>
          <Eyebrow>CAMERA ACCESS</Eyebrow>
          <Title style={{ fontSize: 22 }}>Camera permission needed</Title>
          <Body style={{ color: colors.muted }}>Allow camera access to scan customer QR tickets. Your camera is only used for scanning.</Body>
          <Button label="Allow camera" onPress={() => void requestPermission()} />
          {permission.canAskAgain === false && <Button label="Open device settings" variant="secondary" onPress={() => void Linking.openSettings()} />}
        </Card>
      </Screen>
    );
  }

  if (!eventsQuery.isLoading && !eventsQuery.isError && scanEvents.length === 0) {
    return (
      <Screen style={{ justifyContent: "center" }}>
        <Card><Eyebrow>SCANNER</Eyebrow><Title style={{ fontSize: 22 }}>Scanning is not enabled</Title><Body style={{ color: colors.muted }}>You have no event assignment with ticket scanning permission.</Body></Card>
      </Screen>
    );
  }

  const outcome = result ? OUTCOMES[result.outcome] ?? OUTCOMES.technical_error : null;

  return (
    <Screen style={{ paddingHorizontal: 0, paddingTop: 0, paddingBottom: 0, gap: 0 }}>
      <View style={styles.header}>
        <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Pressable
            onPress={() => router.replace("/(tabs)")}
            style={styles.closeButton}
            accessibilityRole="button"
            accessibilityLabel="Close scanner and return to dashboard"
          >
            <Ionicons name="close" size={22} color={colors.text} />
          </Pressable>
          <View style={{ flex: 1, gap: 4 }}>
            <Eyebrow>LIVE CHECK-IN</Eyebrow>
            <Title numberOfLines={1} style={{ fontSize: 22 }}>{currentEvent?.title ?? "Choose an event"}</Title>
          </View>
        </View>
        <Pressable onPress={() => setTorch((value) => !value)} style={styles.torch} accessibilityRole="button" accessibilityLabel={torch ? "Turn torch off" : "Turn torch on"}>
          <Text style={{ color: torch ? colors.lime : colors.text, fontSize: 13, fontWeight: "700" }}>{torch ? "Torch on" : "Torch"}</Text>
        </Pressable>
      </View>
      {scanEvents.length > 1 && (
        <View style={styles.eventPicker}>
          {scanEvents.map((event) => (
            <Pressable key={event.event_id} onPress={() => {
              setSelectedEventId(event.event_id);
              releaseScanner();
            }} style={[styles.eventPill, selectedEventId === event.event_id && styles.eventPillActive]}>
              <Text numberOfLines={1} style={{ color: selectedEventId === event.event_id ? colors.background : colors.text, fontSize: 12, fontWeight: "600" }}>{event.title}</Text>
            </Pressable>
          ))}
        </View>
      )}
      <View style={styles.cameraArea}>
        <CameraView
          style={StyleSheet.absoluteFill}
          facing="back"
          enableTorch={torch}
          barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
          onBarcodeScanned={!locked.current && !result ? onBarcodeScanned : undefined}
        />
        <View pointerEvents="none" style={styles.overlay}>
          <View style={styles.frame} />
          <Text style={styles.scanHint}>{busy ? "Verifying securely…" : "Align the ticket QR inside the frame"}</Text>
        </View>
        {result && outcome && (
          <View style={styles.resultBackdrop}>
            <Card style={{ width: "100%", borderColor: outcome.color, borderWidth: 1.5 }}>
              <Text style={{ color: outcome.color, fontSize: 12, fontWeight: "800", letterSpacing: 1.3 }}>{outcome.title}</Text>
              <Body>{outcome.message}</Body>
              {result.event_title ? <Text style={{ color: colors.muted, fontSize: 13 }}>{result.event_title}</Text> : null}
              {"ticket_number" in result && result.ticket_number ? <Text style={{ color: colors.text, fontWeight: "700" }}>Ticket {result.ticket_number}</Text> : null}
              {"booking_reference" in result && result.booking_reference ? <Text style={{ color: colors.muted }}>Booking {result.booking_reference}</Text> : null}
              {"checked_in_at" in result && result.checked_in_at ? <Text style={{ color: colors.muted }}>Checked in {new Date(result.checked_in_at).toLocaleTimeString()}</Text> : null}
              {"previous_checkin_at" in result && result.previous_checkin_at ? <Text style={{ color: colors.muted }}>Previous check-in {new Date(result.previous_checkin_at).toLocaleTimeString()}</Text> : null}
              {result.outcome === "technical_error" && <Button label="Retry verification" variant="secondary" onPress={retry} />}
              <Button label="Scan next ticket" onPress={releaseScanner} />
            </Card>
          </View>
        )}
      </View>
      <View style={styles.footer}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
          <Text style={{ color: colors.text, fontWeight: "700" }}>Recent check-ins</Text>
          {historyQuery.isFetching ? <ActivityIndicator size="small" color={colors.lime} /> : null}
        </View>
        {historyQuery.isError ? <Text style={{ color: colors.muted }}>{readableError(historyQuery.error)}</Text> :
          historyQuery.data?.slice(0, 3).map((item, index) => (
            <View key={`${item.ticket_number}-${item.scanned_at}-${index}`} style={styles.historyRow}>
              <View>
                <Text style={{ color: item.result === "success" ? colors.lime : colors.warning, fontSize: 10, fontWeight: "700" }}>{(item.result ?? "").replaceAll("_", " ").toUpperCase()}</Text>
                {item.ticket_number ? <Text style={{ color: colors.text, fontWeight: "600" }}>{item.ticket_number}</Text> : null}
                <Text style={{ color: colors.muted, fontSize: 12 }}>{item.scanner_name}</Text>
              </View>
              <Text style={{ color: colors.lime, fontSize: 12 }}>{new Date(item.scanned_at).toLocaleTimeString()}</Text>
            </View>
          ))}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: 18, paddingVertical: 13, flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: colors.background },
  closeButton: { width: 40, height: 40, borderRadius: 12, borderWidth: 1, borderColor: colors.line, alignItems: "center", justifyContent: "center" },
  torch: { minHeight: 40, paddingHorizontal: 13, borderRadius: 12, borderWidth: 1, borderColor: colors.line, justifyContent: "center" },
  eventPicker: { flexDirection: "row", gap: 7, paddingHorizontal: 16, paddingBottom: 10, backgroundColor: colors.background },
  eventPill: { maxWidth: 170, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 18, backgroundColor: colors.raised },
  eventPillActive: { backgroundColor: colors.lime },
  cameraArea: { flex: 1, minHeight: 360, overflow: "hidden", backgroundColor: "#050605" },
  overlay: { ...StyleSheet.absoluteFillObject, alignItems: "center", justifyContent: "center", gap: 18 },
  frame: { width: 250, height: 250, borderWidth: 2, borderColor: colors.lime, borderRadius: 25, backgroundColor: "transparent" },
  scanHint: { color: "white", backgroundColor: "rgba(0,0,0,.7)", paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16, overflow: "hidden", fontSize: 12 },
  resultBackdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,.78)", justifyContent: "center", padding: 18 },
  footer: { paddingHorizontal: 18, paddingVertical: 13, minHeight: 125, gap: 9, backgroundColor: colors.background },
  historyRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 7 },
});
