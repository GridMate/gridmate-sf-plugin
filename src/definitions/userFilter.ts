/* eslint-disable no-await-in-loop */
/* eslint-disable camelcase */
/**
 * GM - User Filter: a `gmpkg__xDataGrid_Preference__c` record of type "User Filter", holding criteria in
 * gmpkg__xPreference_Value__c. With no grid name it is global: GridMate shows it on every grid of its object. Files at
 * userfilters/<object>.<grid>.<name>.json (<object>.<name>.json when global), matched on name + object + grid + value.
 */
import * as path from 'path';
import { Record } from 'jsforce';

import { canonicalValue, parseValue, serializeValue } from '../engine/jsonValues';
import { ownerOfRecord, RecordOwner } from '../engine/ownerResolver';
import { chunks, IN_CHUNK_SIZE, inList, OrgConnection, queryAll, quote } from '../engine/soqlQueries';
import type { Logger, RecordDefinition } from './registry';

export const PREFERENCE_OBJECT = 'gmpkg__xDataGrid_Preference__c';
export const USER_FILTER_TYPE = 'User Filter';
export const PREFERENCE_NAME_MAX_LENGTH = 80;

/** One User Filter export file. */
export type UserFilterFile = {
  name: string;
  objectApiName: string;
  /** Developer name of the grid. Empty for a global User Filter. */
  gridName?: string;
  description?: string;
  owner?: RecordOwner;
  /** The criteria, as GridMate stores them in gmpkg__xPreference_Value__c. */
  value: unknown;
};

/** What identifies a User Filter in an org: an import updates the one with the same key, or creates it. */
export type UserFilterKey = Pick<UserFilterFile, 'name' | 'objectApiName' | 'gridName' | 'value'>;

/** Name + object + grid name + value. */
export function userFilterKey(filter: UserFilterKey): string {
  return JSON.stringify([filter.name, filter.objectApiName, filter.gridName || '', canonicalValue(filter.value)]);
}

function recordFilterKey(record: Record): string {
  return userFilterKey({
    name: String(record.Name ?? ''),
    objectApiName: String(record.gmpkg__xObject_Name__c ?? ''),
    gridName: String(record.gmpkg__xDataGrid_Name__c ?? ''),
    value: parseValue(record.gmpkg__xPreference_Value__c),
  });
}

export const describeUserFilter = (f: UserFilterKey): string =>
  `"${f.name}" (${f.objectApiName}${f.gridName ? `, grid ${f.gridName}` : ', global'})`;

/** User Filters of `objects`, by key; the oldest when several share a key. */
export async function existingUserFilters(conn: OrgConnection, objects: string[]): Promise<Map<string, string>> {
  const byKey = new Map<string, string>();
  for (const chunk of chunks(objects, IN_CHUNK_SIZE)) {
    const records = await queryAll(
      conn,
      'SELECT Id, Name, gmpkg__xObject_Name__c, gmpkg__xDataGrid_Name__c, gmpkg__xPreference_Value__c ' +
        `FROM ${PREFERENCE_OBJECT} WHERE gmpkg__xPeference_Type__c = ${quote(USER_FILTER_TYPE)} ` +
        `AND gmpkg__xObject_Name__c IN ${inList(chunk)} ORDER BY CreatedDate, Id`
    );
    records.forEach((r) => {
      const key = recordFilterKey(r);
      if (!byKey.has(key)) byKey.set(key, String(r.Id));
    });
  }
  return byKey;
}

/** Warns about the grids among `names` that don't exist in the org: their preferences are imported anyway. */
export async function warnMissingGrids(conn: OrgConnection, names: string[], log: Logger, what: string): Promise<void> {
  const found = new Set<string>();
  for (const chunk of chunks(names, IN_CHUNK_SIZE)) {
    (
      await queryAll(
        conn,
        `SELECT gmpkg__Developer_Name__c FROM gmpkg__xUser_Grid__c WHERE gmpkg__Developer_Name__c IN ${inList(chunk)}`
      )
    ).forEach((r) => found.add(String(r.gmpkg__Developer_Name__c)));
  }
  names
    .filter((n) => !found.has(n))
    .forEach((g) => log.warn(`Grid ${g} doesn't exist in the org: its ${what} are imported anyway`));
}

export const USER_FILTER: RecordDefinition<UserFilterFile> = {
  label: 'User Filter',
  object: PREFERENCE_OBJECT,
  folder: 'userfilters',
  fields: [
    'Id',
    'Name',
    'OwnerId',
    'Owner.Username',
    'gmpkg__xObject_Name__c',
    'gmpkg__xDataGrid_Name__c',
    'gmpkg__xPreference_Value__c',
    'gmpkg__xPreference_Description__c',
  ],
  nameField: 'Name',
  typeCondition: `gmpkg__xPeference_Type__c = ${quote(USER_FILTER_TYPE)}`,
  sortKey: (r) =>
    [r.gmpkg__xObject_Name__c, r.gmpkg__xDataGrid_Name__c, r.Name, r.Id].map((v) => String(v ?? '')).join('\u0000'),

  toFiles: (conn, records) =>
    Promise.resolve(
      records.map((r) => ({
        name: String(r.Name),
        objectApiName: String(r.gmpkg__xObject_Name__c ?? ''),
        gridName: String(r.gmpkg__xDataGrid_Name__c ?? ''),
        description: (r.gmpkg__xPreference_Description__c as string) ?? '',
        owner: ownerOfRecord(r),
        value: parseValue(r.gmpkg__xPreference_Value__c),
      }))
    ),

  /** `<object>.<grid>.<name>`, or `<object>.<name>` when global: only for people, the import reads the file. */
  filePath: (directory, filter, namer) =>
    namer.claim(
      path.join(directory, 'userfilters'),
      [filter.objectApiName, filter.gridName, filter.name].filter(Boolean).join('.')
    ),

  isFile: (content): content is UserFilterFile => {
    const f = content as UserFilterFile | undefined;
    return Boolean(f?.name && f.objectApiName && 'value' in f);
  },

  describe: (filter) => `User Filter ${describeUserFilter(filter)}`,

  planImport: async (conn, filters, log) => {
    await warnMissingGrids(
      conn,
      [...new Set(filters.map((f) => f.gridName ?? '').filter(Boolean))],
      log,
      'User Filters'
    );
    const existing = await existingUserFilters(conn, [...new Set(filters.map((f) => f.objectApiName))]);

    return (filter) => {
      const key = userFilterKey(filter);
      return {
        key,
        existingId: existing.get(key),
        record: {
          Name: filter.name.slice(0, PREFERENCE_NAME_MAX_LENGTH),
          gmpkg__xPeference_Type__c: USER_FILTER_TYPE,
          gmpkg__xObject_Name__c: filter.objectApiName,
          gmpkg__xDataGrid_Name__c: filter.gridName || null,
          gmpkg__xPreference_Value__c: serializeValue(filter.value),
          gmpkg__xPreference_Description__c: filter.description || null,
        },
      };
    };
  },
};
