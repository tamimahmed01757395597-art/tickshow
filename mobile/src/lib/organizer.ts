import { supabase } from "./supabase";

export type OrganizerRole = "organizer" | "scanner";
export type AppAuthorization = {
  authorized: boolean;
  role?: OrganizerRole;
  display_name?: string | null;
  user_id?: string;
};

export type OrganizerEvent = {
  event_id: string;
  title: string;
  cover_image_url: string | null;
  starts_at: string;
  ends_at: string;
  venue_name: string | null;
  venue_address: string | null;
  status: string;
  tickets_sold: number;
  tickets_checked_in: number;
  can_scan: boolean;
  can_manage_staff: boolean;
};

export type EventSummary = Omit<OrganizerEvent, "cover_image_url"> & {
  tickets_valid: number;
};

export type ScanResult = {
  outcome: string;
  event_title: string | null;
  ticket_number: string | null;
  booking_reference: string | null;
  checked_in_at: string | null;
  previous_checkin_at: string | null;
};

export async function fetchAuthorization(): Promise<AppAuthorization> {
  const { data, error } = await supabase.rpc("organizer_app_context");
  if (error) throw error;
  return data as AppAuthorization;
}

export async function fetchAssignedEvents(): Promise<OrganizerEvent[]> {
  const { data, error } = await supabase.rpc("organizer_app_list_events");
  if (error) throw error;
  return data ?? [];
}

export async function fetchEventSummary(eventId: string): Promise<EventSummary> {
  const { data, error } = await supabase.rpc("organizer_app_event_summary", { p_event_id: eventId });
  if (error) throw error;
  if (!data?.[0]) throw new Error("This event is no longer assigned to your account.");
  return data[0];
}

export async function scanTicket(eventId: string, ticketId: string, token: string): Promise<ScanResult> {
  const { data, error } = await supabase.rpc("organizer_app_scan", {
    p_event_id: eventId,
    p_ticket_id: ticketId,
    p_ticket_token: token,
  });
  if (error) throw error;
  if (!data?.[0]) throw new Error("The verification service returned no result.");
  return data[0];
}

export async function fetchScanHistory(eventId: string) {
  const { data, error } = await supabase.rpc("organizer_app_scan_history", {
    p_event_id: eventId,
    p_limit: 50,
  });
  if (error) throw error;
  return data ?? [];
}

export async function fetchEventStaff(eventId: string) {
  const { data, error } = await supabase.rpc("organizer_app_list_staff", { p_event_id: eventId });
  if (error) throw error;
  return data ?? [];
}

export async function searchEligibleStaff(eventId: string, query: string) {
  const { data, error } = await supabase.rpc("organizer_app_search_staff", { p_event_id: eventId, p_query: query });
  if (error) throw error;
  return data ?? [];
}

export async function setEventStaff(eventId: string, userId: string, enabled: boolean) {
  const { error } = await supabase.rpc("organizer_app_set_staff", {
    p_event_id: eventId,
    p_staff_user_id: userId,
    p_enabled: enabled,
  });
  if (error) throw error;
}

export async function inviteEventStaff(eventId: string, email: string) {
  const { data, error } = await supabase.functions.invoke<{ sent: boolean }>("invite-event-staff", {
    body: { event_id: eventId, email: email.trim() },
  });
  if (error) {
    if ("context" in error && error.context instanceof Response) {
      const payload: unknown = await error.context.clone().json().catch(() => null);
      if (
        payload &&
        typeof payload === "object" &&
        "error" in payload &&
        typeof payload.error === "string"
      ) {
        throw new Error(payload.error);
      }
    }
    throw error;
  }
  if (!data?.sent) throw new Error("The invitation email was not sent. Please try again.");
}

export function readableError(error: unknown): string {
  if (error instanceof Error && /network|fetch/i.test(error.message)) {
    return "Connection unavailable. Check your internet and try again.";
  }
  return "We couldn't complete that request. Please try again.";
}
