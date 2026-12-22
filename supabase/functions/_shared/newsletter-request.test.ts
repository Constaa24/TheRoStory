// npm run test:edge
import { isExpired, isWaiting, tokenToSend, type SubscriberRow } from "./newsletter-request.ts";

const assert = (ok: boolean, what: string) => { if (!ok) throw new Error(what); };
const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse("2026-12-22T12:00:00Z");
const ago = (days: number) => new Date(NOW - days * DAY).toISOString();
const row = (over: Partial<SubscriberRow>): SubscriberRow =>
  ({ status: "pending", confirm_token: "first", confirm_sent_at: ago(1), unsubscribed_at: null, ...over });

Deno.test("asking twice keeps the first letter's link", () => {
  assert(tokenToSend(row({}), NOW) === "first", "the link changed");
});

Deno.test("an expired link, a new address and a returning one get a new link", () => {
  assert(tokenToSend(row({ confirm_sent_at: ago(8) }), NOW) !== "first", "expired link reused");
  assert(tokenToSend(null, NOW).length === 36, "no link for a new address");
  assert(tokenToSend(row({ status: "unsubscribed", unsubscribed_at: ago(0.5) }), NOW) !== "first", "link from before the unsubscribe reused");
});

Deno.test("only a link asked for after the unsubscribe can sign someone back up", () => {
  assert(!isWaiting(row({ status: "unsubscribed", confirm_sent_at: ago(3), unsubscribed_at: ago(2) })), "old link accepted");
  assert(isWaiting(row({ status: "unsubscribed", confirm_sent_at: ago(1), unsubscribed_at: ago(2) })), "new link refused");
  assert(!isWaiting(row({ status: "unsubscribed", unsubscribed_at: null })), "unknown unsubscribe date accepted");
  assert(!isWaiting(row({ status: "confirmed" })), "confirmed is not waiting");
});

Deno.test("a link lasts seven days", () => {
  assert(!isExpired(row({ confirm_sent_at: ago(6.9) }), NOW), "expired early");
  assert(isExpired(row({ confirm_sent_at: ago(7.1) }), NOW), "still valid");
});
