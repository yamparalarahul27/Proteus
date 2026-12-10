import type { Queryable } from '../pool.js';

export interface Book {
  id: string;
  name: string;
  recipe: string;
  live_mode: 'off' | 'alert' | 'auto';
  params: unknown;
}

export interface BookRunCounts {
  candidates: number;
  entries: number;
  rejects: number;
}

export function createBooksRepo(db: Queryable) {
  return {
    async enabledBooks(): Promise<Book[]> {
      const { rows } = await db.query<Book>(`
        SELECT id, name, recipe, live_mode, params FROM books WHERE enabled ORDER BY id
      `);
      return rows;
    },

    async claimRun(bookId: string, slot: Date, at: Date): Promise<boolean> {
      const { rowCount } = await db.query(`
        INSERT INTO book_runs (book_id, slot, ran_at, candidates, entries, rejects)
        VALUES ($1, $2, $3, 0, 0, 0) ON CONFLICT (book_id, slot) DO NOTHING
      `, [bookId, slot, at]);
      return rowCount === 1;
    },

    async finishRun(bookId: string, slot: Date, { candidates, entries, rejects }: BookRunCounts): Promise<void> {
      const { rowCount } = await db.query(`
        UPDATE book_runs SET candidates = $3, entries = $4, rejects = $5 WHERE book_id = $1 AND slot = $2
      `, [bookId, slot, candidates, entries, rejects]);
      if (rowCount !== 1) throw new Error('Book run claim is missing');
    },
  };
}
