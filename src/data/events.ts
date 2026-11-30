export type EventCategory =
  | "Concerts & Music"
  | "Sports"
  | "Festivals"
  | "Theatre"
  | "Technology"
  | "Workshops"
  | "Business Events"
  | "Other Experiences";

export type EventLineupItem = {
  name: string;
  role: string;
};

export type TickShowEvent = {
  id: string;
  title: string;
  category: EventCategory;
  date: string;
  dateValue: string;
  time: string;
  venue: string;
  location: string;
  city: string;
  price: number;
  /** Admin-configured cap for one booking; used by both paid and free events. */
  maxPerOrder: number;
  status: string;
  /** Set when an administrator cancels or rejects the linked catalog event. */
  isCancelled?: boolean;
  image: string;
  imageAlt: string;
  about: string;
  lineup: EventLineupItem[];
};

export const EVENT_CATEGORIES: EventCategory[] = [
  "Concerts & Music",
  "Sports",
  "Festivals",
  "Theatre",
  "Technology",
  "Workshops",
  "Business Events",
  "Other Experiences",
];
