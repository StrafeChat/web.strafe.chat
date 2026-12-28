import { createEffect, createSignal, on, type Accessor } from 'solid-js';

/**
 * A list read a page at a time, newest first, by the id of the last row shown. `source` picks
 * which list; when it changes the rows start over, and an answer for the old one is dropped.
 */
export function createPagedList<S, T>(opts: {
  source: Accessor<S>;
  size: number;
  load: (source: S, page: { before?: string; limit: number }) => Promise<T[]>;
  id: (row: T) => string;
}) {
  const [rows, setRows] = createSignal<T[]>();
  const [more, setMore] = createSignal(false);
  const [loading, setLoading] = createSignal(false);
  const [failed, setFailed] = createSignal(false);
  let run = 0;

  async function fetchPage(fresh: boolean) {
    const mine = ++run;
    const shown = fresh ? [] : (rows() ?? []);
    const last = shown[shown.length - 1];
    setLoading(true);
    setFailed(false);
    try {
      const page = await opts.load(opts.source(), { before: last && opts.id(last), limit: opts.size });
      if (mine !== run) return;
      // An instance from before there were pages answers with its first page every time.
      const seen = new Set(shown.map(opts.id));
      const added = page.filter((r) => !seen.has(opts.id(r)));
      // `rows()` again: one may have been removed while this was on its way.
      setRows(fresh ? added : [...(rows() ?? []), ...added]);
      setMore(page.length >= opts.size && added.length > 0);
    } catch {
      if (mine === run) setFailed(true);
    } finally {
      if (mine === run) setLoading(false);
    }
  }

  createEffect(
    on(opts.source, () => {
      setRows(undefined);
      setMore(false);
      void fetchPage(true);
    }),
  );

  return {
    /** Undefined until the first page is here. */
    rows,
    more,
    loading,
    /** The last read failed: the first one when there are no rows, otherwise the next page. */
    failed,
    reload: () => void fetchPage(true),
    loadMore: () => void fetchPage(false),
    /** Takes out a row that no longer belongs here, and keeps the place in the rest. */
    remove(id: string) {
      const left = (rows() ?? []).filter((r) => opts.id(r) !== id);
      setRows(left);
      if (left.length === 0 && more()) void fetchPage(true);
    },
  };
}

export type PagedList<T> = ReturnType<typeof createPagedList<unknown, T>>;
