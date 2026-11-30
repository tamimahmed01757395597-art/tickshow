/**
 * @typedef {{ ticketId: string; token: string }} TicketQr
 * @param {string} raw
 * @returns {TicketQr | null}
 */
export function parseTickShowQr(raw) {
  const input = raw.trim();
  if (!input || input.length > 4096) return null;

  let pathAndQuery = input;
  const hashAt = input.indexOf("#");
  if (hashAt >= 0) pathAndQuery = input.slice(hashAt + 1);
  else {
    try {
      const url = new URL(input);
      pathAndQuery = `${url.pathname}${url.search}`;
    } catch {
      if (!input.startsWith("/") && !/^ticket\//i.test(input)) return null;
    }
  }

  const queryAt = pathAndQuery.indexOf("?");
  const path = queryAt < 0 ? pathAndQuery : pathAndQuery.slice(0, queryAt);
  const query = queryAt < 0 ? "" : pathAndQuery.slice(queryAt + 1);
  const match = path.match(/^\/?ticket\/([^/?#]+)\/?$/i);
  let ticketId = "";
  try {
    ticketId = match?.[1] ? decodeURIComponent(match[1]) : "";
  } catch {
    return null;
  }
  const token = new URLSearchParams(query).get("v") ?? "";
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const verificationToken = /^[A-Za-z0-9_-]{32,128}$/;
  if (!uuid.test(ticketId) || !verificationToken.test(token)) return null;
  return { ticketId, token };
}
