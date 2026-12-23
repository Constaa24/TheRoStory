/** What every reader and writer of the database shares: rows, and what can go wrong with them. */
import { say } from '../locale';

/** A row as the database answers it, its columns named as in SQL. */
export type Row = Record<string, unknown>;

/**
 * The database writes title_en, the app titleEn. Every column follows that
 * rule, so names are converted rather than looked up in a list: the list this
 * replaced had no entry for by_staff, and the badge on the site's own notes
 * never showed. Only the row's own columns: what a JSON column holds stays
 * as it was written.
 */
export const fromRow = <T>(row: Row): T =>
  Object.fromEntries(
    Object.entries(row).map(([name, value]) => [name.replace(/_([a-z0-9])/g, (_, letter: string) => letter.toUpperCase()), value]),
  ) as T;

export const fromRows = <T>(rows: Row[]): T[] => rows.map((row) => fromRow<T>(row));

type Answer = { data: unknown; error: unknown };

/** The rows an answer holds, or its error, thrown. */
export const rowsOf = ({ data, error }: Answer): Row[] => {
  if (error) throw error;
  return (data ?? []) as Row[];
};

/**
 * Every row a query matches, a page at a time.
 *
 * PostgREST caps a response at the project's `max-rows` (1,000) whatever
 * `.limit()` asks for, and cuts it short without an error, so anything that
 * can grow past that (the archive, the desk's daily reads, notes) has to
 * page. `page(from, to)` builds the query for one window: it must apply
 * `.range(from, to)` to a total order, ending in a unique column, so
 * consecutive windows neither overlap nor skip a row.
 */
export const fetchAllRows = async <T = Row>(
  page: (from: number, to: number) => PromiseLike<Answer>,
  { pageSize = 1000, maxPages = 100 }: { pageSize?: number; maxPages?: number } = {},
): Promise<T[]> => {
  const rows: Row[] = [];
  for (let i = 0; i < maxPages; i++) {
    const from = i * pageSize;
    const batch = rowsOf(await page(from, from + pageSize - 1));
    rows.push(...batch);
    if (batch.length < pageSize) break;
  }
  return rows as T[];
};

/**
 * PostgREST answers an update or delete that matched no row with a plain
 * success. A save into a story deleted elsewhere, or one the writer may no
 * longer touch (row-level security hides it), then looked as if it had worked
 * and the editor closed over lost work. Writes ask for the changed rows back
 * and pass them here: none is a failure.
 */
export class NoRowChangedError extends Error {
  constructor(what: 'story' | 'note' | 'journey' | 'shelf' | 'stories' = 'story') {
    super(
      say(
        `Nothing was saved: this ${what === 'stories' ? 'selection' : what} no longer exists, or you are no longer allowed to change it.`,
        `Nu s-a salvat nimic: ${what === 'story' ? 'această poveste' : what === 'note' ? 'această notă' : what === 'journey' ? 'acest traseu' : what === 'shelf' ? 'acest raft' : 'această selecție'} nu mai există sau nu mai ai dreptul să ${what === 'journey' || what === 'shelf' ? 'îl' : 'o'} modifici.`,
      ),
    );
    this.name = 'NoRowChangedError';
  }
}

export const requireRows = (
  data: unknown[] | null | undefined,
  what: ConstructorParameters<typeof NoRowChangedError>[0] = 'story',
  expected = 1,
): void => {
  if (!data || data.length < expected) throw new NoRowChangedError(what);
};
