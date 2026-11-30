import assert from "node:assert/strict";
import test from "node:test";
import { parseTickShowQr } from "../src/lib/ticketQr.js";

const ticketId = "8f82c2e9-a64d-4c9e-914f-6ba42599d8d1";
const token = "A".repeat(48);

test("parses the existing TickShow hash URL ticket format", () => {
  assert.deepEqual(
    parseTickShowQr(`https://tickshow.example/#/ticket/${ticketId}?v=${token}`),
    { ticketId, token },
  );
});

test("parses a relative ticket path with extra query parameters", () => {
  assert.deepEqual(
    parseTickShowQr(`/#/ticket/${ticketId}?source=email&v=${token}`),
    { ticketId, token },
  );
});

test("rejects malformed, unrelated, oversized and invalid-token QR data", () => {
  assert.equal(parseTickShowQr(`https://example.test/events/${ticketId}?v=${token}`), null);
  assert.equal(parseTickShowQr(`/ticket/${ticketId}?v=short`), null);
  assert.equal(parseTickShowQr(`/ticket/%E0%A4%A?v=${token}`), null);
  assert.equal(parseTickShowQr(`x`.repeat(4097)), null);
  assert.equal(parseTickShowQr("not a ticket"), null);
});
