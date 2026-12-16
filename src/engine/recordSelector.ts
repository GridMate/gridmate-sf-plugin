/* eslint-disable no-await-in-loop */
/** Which records an export reads: --name, --query, both, or every record. */
import { Record } from 'jsforce';

import { chunks, IN_CHUNK_SIZE, inList, OrgConnection, queryAll } from './soqlQueries';

/**
 * Which records an export reads: those with one of `names` and those the `soql` query returns (their Ids). With
 * neither, every record.
 */
export type Selection = { names?: string[]; soql?: string };

/** What to query: the object, its fields, the field --name matches, and a condition every record meets. */
export type SelectTarget = { object: string; fields: string[]; nameField: string; typeCondition?: string };

/** The selection of the --name (comma-separated) and --query flags of an export command. */
export function selectionFromFlags(flags: { name?: string; query?: string }): Selection {
  const names = flags.name
    ?.split(',')
    .map((n) => n.trim())
    .filter(Boolean);
  return { names: names?.length ? names : undefined, soql: flags.query };
}

/** The records of `selection`, each once. Names and Ids are queried in batches. */
export async function selectRecords(
  conn: OrgConnection,
  target: SelectTarget,
  selection: Selection
): Promise<Record[]> {
  const conditions: string[] = [];
  if (!selection.names?.length && !selection.soql) conditions.push('');
  chunks(selection.names ?? [], IN_CHUNK_SIZE).forEach((c) => conditions.push(`${target.nameField} IN ${inList(c)}`));
  if (selection.soql) {
    const ids = [...new Set((await queryAll(conn, selection.soql)).map((r) => String(r.Id)))];
    chunks(ids, IN_CHUNK_SIZE).forEach((c) => conditions.push(`Id IN ${inList(c)}`));
  }

  const select = `SELECT ${target.fields.join(', ')} FROM ${target.object}`;
  const byId = new Map<string, Record>();
  for (const condition of conditions) {
    const where = [target.typeCondition, condition].filter(Boolean).join(' AND ');
    (await queryAll(conn, where ? `${select} WHERE ${where}` : select)).forEach((r) => byId.set(String(r.Id), r));
  }
  return [...byId.values()];
}
