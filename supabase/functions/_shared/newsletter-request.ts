// The rules for a newsletter confirmation link, shared by newsletter-subscribe
// (which issues it) and newsletter-confirm (which accepts it).

export const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export type SubscriberRow = {
  status: string;
  confirm_token: string | null;
  confirm_sent_at: string | null;
  unsubscribed_at: string | null;
};

const at = (value: string | null): number => (value ? new Date(value).getTime() : 0);

/**
 * A confirmation is waiting for its click. An address that unsubscribed stays
 * "unsubscribed" until the new link is opened: anyone can type an address into
 * the form, and that alone must not change what its owner decided. A link
 * from before the unsubscribe never signs anyone back up.
 */
export const isWaiting = (row: SubscriberRow): boolean =>
  row.status === "pending" ||
  (row.status === "unsubscribed" && !!row.unsubscribed_at && at(row.confirm_sent_at) > at(row.unsubscribed_at));

/** The link was sent too long ago to be accepted. */
export const isExpired = (row: SubscriberRow, now = Date.now()): boolean =>
  now - at(row.confirm_sent_at) > TOKEN_TTL_MS;

/**
 * The link to put in the next letter: the one already sent while it still
 * works, so asking twice doesn't break the first letter, else a new one.
 */
export const tokenToSend = (row: SubscriberRow | null, now = Date.now()): string =>
  row?.confirm_token && isWaiting(row) && !isExpired(row, now) ? row.confirm_token : crypto.randomUUID();
