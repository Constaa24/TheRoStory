/**
 * How far down each page of this visit the reader was, by history entry, so
 * Back and Forward can put them where they left off.
 */
const positions = new Map<string, number>();

export const rememberScroll = (key: string) => { positions.set(key, window.scrollY); };

/** undefined for a page not visited yet. */
export const savedScroll = (key: string): number | undefined => positions.get(key);
