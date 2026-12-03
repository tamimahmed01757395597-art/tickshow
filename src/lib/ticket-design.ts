import type { Json } from "../types/database";

/** A6 page and logo/art panel geometry shared by the preview and PDF. */
export const TICKET_PAGE = Object.freeze({ width: 105, height: 148 });
export const TICKET_LOGO_PANEL = Object.freeze({
  x: 8,
  y: 9,
  width: 22,
  height: 14,
});

export type LogoFit = "contain" | "cover";
export type BackgroundMode = "fit" | "custom";

export type TicketDesign = {
  backgroundColor: string;
  primaryColor: string;
  secondaryColor: string;
  logoPath: string | null;
  logoFit: LogoFit;
  logoScale: number;
  logoOffsetX: number;
  logoOffsetY: number;
  backgroundFit: LogoFit;
  backgroundScale: number;
  backgroundOffsetX: number;
  backgroundOffsetY: number;
  backgroundMode: BackgroundMode;
  backgroundWidth: number;
  backgroundHeight: number;
  backgroundX: number;
  backgroundY: number;
  backgroundImagePath: string | null;
  title: string;
  subtitle: string;
  fontSize: number;
  textAlign: "left" | "center" | "right";
  showEventDate: boolean;
  showEventTime: boolean;
  showVenue: boolean;
  showGuestName: boolean;
  showBookingReference: boolean;
  qrPosition: "left" | "center" | "right";
  qrSize: number;
  footerText: string;
};

export const DEFAULT_TICKET_DESIGN: TicketDesign = {
  backgroundColor: "#fffdf6",
  primaryColor: "#f2c744",
  secondaryColor: "#111111",
  logoPath: "tickshow-default-logo",
  logoFit: "contain",
  logoScale: 1,
  logoOffsetX: 0,
  logoOffsetY: 0,
  backgroundFit: "cover",
  backgroundScale: 1,
  backgroundOffsetX: 0,
  backgroundOffsetY: 0,
  backgroundMode: "fit",
  backgroundWidth: TICKET_PAGE.width,
  backgroundHeight: TICKET_PAGE.height,
  backgroundX: 0,
  backgroundY: 0,
  backgroundImagePath: null,
  title: "",
  subtitle: "ADMIT ONE",
  fontSize: 18,
  textAlign: "left",
  showEventDate: true,
  showEventTime: true,
  showVenue: true,
  showGuestName: true,
  showBookingReference: true,
  qrPosition: "right",
  qrSize: 32,
  footerText: "Thank you for joining us. Enjoy the event.",
};

export function ticketDesignToJson(design: TicketDesign): Json {
  return {
    version: 1,
    backgroundColor: design.backgroundColor,
    primaryColor: design.primaryColor,
    secondaryColor: design.secondaryColor,
    logoPath: design.logoPath,
    logoFit: design.logoFit,
    logoScale: design.logoScale,
    logoOffsetX: design.logoOffsetX,
    logoOffsetY: design.logoOffsetY,
    backgroundFit: design.backgroundFit,
    backgroundScale: design.backgroundScale,
    backgroundOffsetX: design.backgroundOffsetX,
    backgroundOffsetY: design.backgroundOffsetY,
    backgroundMode: design.backgroundMode,
    backgroundWidth: design.backgroundWidth,
    backgroundHeight: design.backgroundHeight,
    backgroundX: design.backgroundX,
    backgroundY: design.backgroundY,
    backgroundImagePath: design.backgroundImagePath,
    title: design.title,
    subtitle: design.subtitle,
    fontSize: design.fontSize,
    textAlign: design.textAlign,
    showEventDate: design.showEventDate,
    showEventTime: design.showEventTime,
    showVenue: design.showVenue,
    showGuestName: design.showGuestName,
    showBookingReference: design.showBookingReference,
    qrPosition: design.qrPosition,
    qrSize: design.qrSize,
    footerText: design.footerText,
  };
}

export function normalizeTicketDesign(value: unknown): TicketDesign {
  if (value == null) return { ...DEFAULT_TICKET_DESIGN };
  if (typeof value !== "object" || Array.isArray(value)) {
    throw new Error("This event's ticket design is not valid.");
  }

  const input = value as Record<string, unknown>;
  const defaults = DEFAULT_TICKET_DESIGN;
  const color = (key: string, fallback: string) => {
    const candidate = input[key] ?? fallback;
    if (typeof candidate !== "string" || !/^#[0-9a-f]{6}$/i.test(candidate)) {
      throw new Error(`Ticket design ${key} must be a six-digit hex color.`);
    }
    return candidate.toLowerCase();
  };
  const text = (key: string, fallback: string, limit: number) => {
    const candidate = input[key] ?? fallback;
    if (typeof candidate !== "string" || candidate.length > limit) {
      throw new Error(`Ticket design ${key} must be text no longer than ${limit} characters.`);
    }
    return candidate;
  };
  const ticketText = (key: string, fallback: string, limit: number) => {
    const value = text(key, fallback, limit);
    return /demo/i.test(value) ? fallback : value;
  };
  const choice = <T extends string>(key: string, values: readonly T[], fallback: T): T => {
    const candidate = input[key] ?? fallback;
    if (typeof candidate !== "string" || !values.includes(candidate as T)) {
      throw new Error(`Ticket design ${key} is not supported.`);
    }
    return candidate as T;
  };
  const boolean = (key: string, fallback: boolean) => {
    const candidate = input[key] ?? fallback;
    if (typeof candidate !== "boolean") {
      throw new Error(`Ticket design ${key} must be a boolean.`);
    }
    return candidate;
  };
  const number = (key: string, fallback: number, min: number, max: number) => {
    const candidate = input[key] ?? fallback;
    if (typeof candidate !== "number" || !Number.isFinite(candidate) || candidate < min || candidate > max) {
      throw new Error(`Ticket design ${key} must be between ${min} and ${max}.`);
    }
    return candidate;
  };
  const path = (key: string) => {
    const candidate = input[key] ?? null;
    if (candidate !== null && (typeof candidate !== "string" || candidate.length > 512)) {
      throw new Error(`Ticket design ${key} is not a valid storage path.`);
    }
    return candidate;
  };

  return {
    backgroundColor: color("backgroundColor", defaults.backgroundColor),
    primaryColor: color("primaryColor", defaults.primaryColor),
    secondaryColor: color("secondaryColor", defaults.secondaryColor),
    logoPath: path("logoPath"),
    logoFit: choice("logoFit", ["contain", "cover"], defaults.logoFit),
    logoScale: number("logoScale", defaults.logoScale, 0.5, 2),
    logoOffsetX: number("logoOffsetX", defaults.logoOffsetX, -8, 12),
    logoOffsetY: number("logoOffsetY", defaults.logoOffsetY, -6, 8),
    backgroundFit: choice("backgroundFit", ["contain", "cover"], defaults.backgroundFit),
    backgroundScale: number("backgroundScale", defaults.backgroundScale, 0.5, 2),
    backgroundOffsetX: number("backgroundOffsetX", defaults.backgroundOffsetX, -20, 20),
    backgroundOffsetY: number("backgroundOffsetY", defaults.backgroundOffsetY, -30, 30),
    backgroundMode: choice("backgroundMode", ["fit", "custom"], defaults.backgroundMode),
    backgroundWidth: number("backgroundWidth", defaults.backgroundWidth, 5, 300),
    backgroundHeight: number("backgroundHeight", defaults.backgroundHeight, 5, 400),
    backgroundX: number("backgroundX", defaults.backgroundX, -210, 210),
    backgroundY: number("backgroundY", defaults.backgroundY, -296, 296),
    backgroundImagePath: path("backgroundImagePath"),
    title: ticketText("title", defaults.title, 120),
    subtitle: ticketText("subtitle", defaults.subtitle, 160),
    fontSize: number("fontSize", defaults.fontSize, 12, 32),
    textAlign: choice("textAlign", ["left", "center", "right"], defaults.textAlign),
    showEventDate: boolean("showEventDate", defaults.showEventDate),
    showEventTime: boolean("showEventTime", defaults.showEventTime),
    showVenue: boolean("showVenue", defaults.showVenue),
    showGuestName: boolean("showGuestName", defaults.showGuestName),
    showBookingReference: boolean("showBookingReference", defaults.showBookingReference),
    qrPosition: choice("qrPosition", ["left", "center", "right"], defaults.qrPosition),
    qrSize: number("qrSize", defaults.qrSize, 22, 40),
    footerText: ticketText("footerText", defaults.footerText, 240),
  };
}

export type TicketImagePlacement = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type TicketLogoPlacement = TicketImagePlacement;

/**
 * Computes an image rectangle inside a frame, in millimetres. Offsets are
 * relative to the auto-fitted centre so the same values work for any uploaded
 * aspect ratio.
 */
export function getTicketImagePlacement(
  image: { width: number; height: number },
  frame: { width: number; height: number },
  fit: LogoFit,
  scale: number,
  offsetX: number,
  offsetY: number,
): TicketImagePlacement {
  const imageWidth = Math.max(1, image.width);
  const imageHeight = Math.max(1, image.height);
  const fitRatio =
    fit === "cover"
      ? Math.max(frame.width / imageWidth, frame.height / imageHeight)
      : Math.min(frame.width / imageWidth, frame.height / imageHeight);
  const width = imageWidth * fitRatio * scale;
  const height = imageHeight * fitRatio * scale;
  return {
    x: (frame.width - width) / 2 + offsetX,
    y: (frame.height - height) / 2 + offsetY,
    width,
    height,
  };
}

export function getTicketLogoPlacement(
  image: { width: number; height: number },
  design: TicketDesign,
): TicketImagePlacement {
  return getTicketImagePlacement(
    image,
    TICKET_LOGO_PANEL,
    design.logoFit,
    design.logoScale,
    design.logoOffsetX,
    design.logoOffsetY,
  );
}

export function getTicketBackgroundPlacement(
  image: { width: number; height: number },
  design: TicketDesign,
): TicketImagePlacement {
  if (design.backgroundMode === "custom") {
    return {
      x: design.backgroundX,
      y: design.backgroundY,
      width: Math.max(1, design.backgroundWidth),
      height: Math.max(1, design.backgroundHeight),
    };
  }
  return getTicketImagePlacement(
    image,
    TICKET_PAGE,
    design.backgroundFit,
    design.backgroundScale,
    design.backgroundOffsetX,
    design.backgroundOffsetY,
  );
}
