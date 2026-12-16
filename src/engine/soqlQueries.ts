/**
 * The connection the engine uses, and SOQL built and run safely: quoted values, long lists split into batches, every
 * result fetched.
 */
import { Record } from 'jsforce';

/** The part of a jsforce connection the engine uses. */
export type OrgConnection = {
  query(soql: string, options?: object): Promise<{ records: Record[] }>;
  insert(type: string, records: Record[]): Promise<SaveResult[]>;
  update(type: string, records: Record[]): Promise<SaveResult[]>;
  identity(): Promise<{ user_id: string }>;
};

export type SaveResult = { success: boolean; id?: string; errors?: unknown };

/** Values per `IN (…)` list, to keep each query under the SOQL length limit. */
export const IN_CHUNK_SIZE = 200;

const FETCH = { autoFetch: true, maxFetch: 100_000 };

/** A SOQL string literal. */
export const quote = (value: string): string => `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

/** A SOQL `IN` list: `('a', 'b')`. */
export const inList = (values: string[]): string => `(${values.map(quote).join(', ')})`;

export function chunks<T>(items: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < items.length; i += size) result.push(items.slice(i, i + size));
  return result;
}

/** Every record `soql` returns, past the first batch of 2,000. */
export async function queryAll(conn: OrgConnection, soql: string): Promise<Record[]> {
  return (await conn.query(soql, FETCH)).records;
}
