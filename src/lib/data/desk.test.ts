import { describe, it, expect } from 'vitest';
import { groupNotes, lastDays, searchable, slugify, SLUG_PATTERN, statusOf } from './desk';

describe('words for searching and for addresses', () => {
  it('finds a name typed without its accents', () => {
    expect(searchable(' Vlad Țepeș ')).toBe('vlad tepes');
    expect(searchable('Bran’s Castle')).toBe("bran's castle");
  });

  it('an address keeps only plain letters, numbers and single dashes', () => {
    expect(slugify('Power and stone, 1977–1989', 60)).toBe('power-and-stone-1977-1989');
    expect(slugify('  „Țară și oameni”  ', 60)).toBe('tara-si-oameni');
    // Cut short, it still doesn't end in a dash.
    expect(slugify('Power and stone', 10)).toBe('power-and');
    expect(slugify('Power and stone', 10)).toMatch(SLUG_PATTERN);
  });
});

describe('statusOf', () => {
  it('is published, scheduled or a draft', () => {
    expect(statusOf({ isPublished: true, publishAt: null })).toBe('published');
    expect(statusOf({ isPublished: false, publishAt: '2026-12-01T07:00:00Z' })).toBe('scheduled');
    expect(statusOf({ isPublished: false, publishAt: null })).toBe('draft');
    expect(statusOf({ isPublished: false })).toBe('draft');
  });

  it('a published story is published, whatever schedule it once had', () => {
    expect(statusOf({ isPublished: true, publishAt: '2026-12-01T07:00:00Z' })).toBe('published');
  });
});

describe('lastDays', () => {
  it('ends today, oldest first', () => {
    expect(lastDays(3, new Date('2026-11-13T10:00:00Z'))).toEqual(['2026-11-11', '2026-11-12', '2026-11-13']);
  });

  it("counts Bucharest's days, not UTC's", () => {
    // 22:30 UTC is already half past midnight on the 14th in Bucharest.
    expect(lastDays(2, new Date('2026-11-13T22:30:00Z'))).toEqual(['2026-11-13', '2026-11-14']);
  });

  it('crosses months and years', () => {
    expect(lastDays(3, new Date('2026-03-01T10:00:00Z'))).toEqual(['2026-02-27', '2026-02-28', '2026-03-01']);
    expect(lastDays(2, new Date('2027-01-01T10:00:00Z'))).toEqual(['2026-12-31', '2027-01-01']);
  });

  it('keeps every day across the clock changes', () => {
    // Just after midnight on 30 March 2026 (summer time began on the 29th):
    // stepping back 24 hours from now used to land on the 28th, skipping the 29th.
    expect(lastDays(3, new Date('2026-03-29T21:30:00Z'))).toEqual(['2026-03-28', '2026-03-29', '2026-03-30']);
    // 23:30 on 25 October 2026 (winter time began that night): 24 hours
    // earlier was still the 25th in summer time, so the day came out twice.
    expect(lastDays(2, new Date('2026-10-25T21:30:00Z'))).toEqual(['2026-10-24', '2026-10-25']);
  });

  it('gives consecutive, distinct days at every hour of the year', () => {
    // The hours that go wrong are collected and checked once: an expect()
    // per day per hour (over 250,000 of them) took this test past the 5 s
    // timeout on CI's slower machines.
    const start = Date.parse('2026-01-01T00:00:00Z');
    const wrong: string[] = [];
    for (let h = 0; h < 365 * 24; h++) {
      const at = new Date(start + h * 3_600_000);
      const days = lastDays(30, at);
      const consecutive = days.every((d, i) => i === 0 || Date.parse(d) - Date.parse(days[i - 1]) === 86_400_000);
      if (new Set(days).size !== 30 || !consecutive) wrong.push(at.toISOString());
    }
    expect(wrong).toEqual([]);
  });
});

describe('groupNotes', () => {
  const note = (id: string, flags: number, hiddenAt: string | null = null) => ({ id, flags, hiddenAt });

  it('flagged: on the site and flagged, most flags first', () => {
    const g = groupNotes([note('a', 1), note('b', 0), note('c', 3), note('d', 5, '2026-11-10T10:00:00Z')]);
    expect(g.flagged.map((n) => n.id)).toEqual(['c', 'a']);
  });

  it('on the site: every note not hidden, flagged or not; hidden: the rest', () => {
    const g = groupNotes([note('a', 1), note('b', 0), note('d', 5, '2026-11-10T10:00:00Z')]);
    expect(g.visible.map((n) => n.id)).toEqual(['a', 'b']);
    expect(g.hidden.map((n) => n.id)).toEqual(['d']);
  });

  it('copes with nothing', () => {
    expect(groupNotes([])).toEqual({ flagged: [], visible: [], hidden: [] });
  });
});

