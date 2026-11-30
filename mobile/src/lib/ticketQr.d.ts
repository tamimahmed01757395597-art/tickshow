export type TicketQr = { ticketId: string; token: string };
export function parseTickShowQr(raw: string): TicketQr | null;
