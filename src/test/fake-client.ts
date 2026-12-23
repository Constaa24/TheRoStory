/** One request a test's stand-in for the database was sent. */
export type Asked = {
  table: string;
  /** Every step of the query, in order: ['select', 'id'], ['eq', 'id', 'a1']… */
  steps: [name: string, ...args: unknown[]][];
};

/** The arguments of a request's first `name` step: step(q, 'eq') is ['id', 'a1']. */
export const step = (asked: Asked, name: string): unknown[] | undefined => asked.steps.find(([n]) => n === name)?.slice(1);

type Reply = { data?: unknown; error?: unknown; count?: number };

/**
 * Stands in for the Supabase client. Every query is written down in `asked`
 * and answered with whatever `reply` makes of it.
 */
export const fakeClient = () => {
  const db = {
    asked: [] as Asked[],
    reply: (_: Asked): Reply => ({ data: [] }),
    from: (table: string): unknown => {
      const query: Asked = { table, steps: [] };
      const builder: unknown = new Proxy({}, {
        get: (_, name: string) => {
          // Awaiting the query is what sends it.
          if (name === 'then') {
            return (...then: Parameters<Promise<Reply>['then']>) => {
              db.asked.push(query);
              return Promise.resolve<Reply>({ data: null, error: null, ...db.reply(query) }).then(...then);
            };
          }
          return (...args: unknown[]) => { query.steps.push([name, ...args]); return builder; };
        },
      });
      return builder;
    },
  };
  return db;
};
