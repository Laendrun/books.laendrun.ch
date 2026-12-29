// Gives any synchronous SQLite the parts of the Cloudflare D1 interface that api.js uses.
export function wrap(query, exec) {
  const prepare = (text, args = []) => ({
    bind: (...a) => prepare(text, a),
    now: () => query(text, args),
    all: async () => ({ results: query(text, args) }),
    first: async () => query(text, args)[0] ?? null,
    run: async () => void query(text, args),
  });
  return {
    prepare,
    batch: async (steps) => {
      exec('BEGIN');
      try {
        for (const s of steps) s.now();
        exec('COMMIT');
      } catch (err) {
        exec('ROLLBACK');
        throw err;
      }
    },
  };
}
