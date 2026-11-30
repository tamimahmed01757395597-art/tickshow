type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  public: {
    Tables: Record<string, never>;
    Views: Record<string, never>;
    Functions: {
      organizer_app_context: { Args: Record<string, never>; Returns: Json };
      organizer_app_list_events: {
        Args: Record<string, never>;
        Returns: Array<{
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
        }>;
      };
      organizer_app_event_summary: {
        Args: { p_event_id: string };
        Returns: Array<{
          event_id: string;
          title: string;
          starts_at: string;
          ends_at: string;
          venue_name: string | null;
          venue_address: string | null;
          status: string;
          tickets_sold: number;
          tickets_valid: number;
          tickets_checked_in: number;
          can_scan: boolean;
          can_manage_staff: boolean;
        }>;
      };
      organizer_app_scan: {
        Args: { p_event_id: string; p_ticket_id: string; p_ticket_token: string };
        Returns: Array<{
          outcome: string;
          event_title: string | null;
          ticket_number: string | null;
          booking_reference: string | null;
          checked_in_at: string | null;
          previous_checkin_at: string | null;
        }>;
      };
      organizer_app_scan_history: {
        Args: { p_event_id: string; p_limit?: number };
        Returns: Array<{ ticket_number: string | null; scanner_name: string; result: string; scanned_at: string }>;
      };
      organizer_app_list_staff: {
        Args: { p_event_id: string };
        Returns: Array<{ user_id: string; full_name: string; permission: string; status: string; assigned_at: string }>;
      };
      organizer_app_search_staff: {
        Args: { p_event_id: string; p_query: string };
        Returns: Array<{ user_id: string; full_name: string }>;
      };
      organizer_app_set_staff: {
        Args: { p_event_id: string; p_staff_user_id: string; p_enabled: boolean };
        Returns: undefined;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};
