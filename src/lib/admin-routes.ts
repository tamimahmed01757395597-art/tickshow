/**
 * Hidden administrator route configuration.
 *
 * TickShow is a hash-routed single-page app, so "paths" below are hash
 * segments. The base URL is intentionally obscure, but obscurity is not an
 * access control: every admin read/write is still authorized by Supabase RLS
 * and role-checked SECURITY DEFINER functions.
 */

export const ADMIN_BASE_PATH = "tickshow-control";
export const ADMIN_LOGIN_PATH = `${ADMIN_BASE_PATH}/login`;
export const ADMIN_INVITE_PATH = `${ADMIN_BASE_PATH}/invite`;

export type AdminSectionId =
  | "overview"
  | "events"
  | "customers"
  | "orders"
  | "payments"
  | "support"
  | "activity"
  | "staff"
  | "showcase"
  | "ticket-design"
  | "settings";

const SECTION_ALIASES: Record<string, AdminSectionId> = {
  overview: "overview",
  dashboard: "overview",
  events: "events",
  users: "customers",
  customers: "customers",
  organizers: "staff",
  staff: "staff",
  orders: "orders",
  payments: "payments",
  refunds: "payments",
  support: "support",
  activity: "activity",
  showcase: "showcase",
  "ticket-design": "ticket-design",
  settings: "settings",
};

const SECTION_SLUGS: Record<AdminSectionId, string> = {
  overview: "dashboard",
  events: "events",
  customers: "users",
  orders: "orders",
  payments: "payments",
  support: "support",
  activity: "activity",
  staff: "organizers",
  showcase: "showcase",
  "ticket-design": "ticket-design",
  settings: "settings",
};

export function isAdminRoutePath(path: string): boolean {
  return path === ADMIN_BASE_PATH || path.startsWith(`${ADMIN_BASE_PATH}/`);
}

export function resolveAdminSection(subpath: string): AdminSectionId | null {
  const slug = subpath.replace(/^\/+|\/+$/g, "").toLowerCase();
  if (!slug) return "overview";
  return SECTION_ALIASES[slug] ?? null;
}

export function adminSectionHref(section: AdminSectionId): string {
  return `#/${ADMIN_BASE_PATH}/${SECTION_SLUGS[section]}`;
}

export function adminHref(subpath = ""): string {
  return `#/${ADMIN_BASE_PATH}${subpath ? `/${subpath}` : ""}`;
}

/** Retired admin entry points must render 404, never the dashboard. */
export function isRetiredAdminPath(path: string): boolean {
  return (
    path === "admin" ||
    path.startsWith("admin/") ||
    path === "staff-access" ||
    path === "staff-invite"
  );
}
