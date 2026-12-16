/* eslint-disable no-await-in-loop */
/* eslint-disable camelcase */
/**
 * GM - Quick Filter Link: a `gmpkg__xDataGrid_Preference__c` record of type "Quick Filter Link" that puts a User Filter
 * on one grid. gmpkg__xPreference_Target__c is the User Filter's Id, its Name is the User Filter's name and its value
 * holds the auto-refresh setting (`{"refreshDelay":"3"}`, or empty). GridMate keeps one link per User Filter, grid and
 * user. Files at filterlinks/<object>.<grid>.<name>.json; a file names its User Filter by key, since Ids differ
 * between orgs.
 */
import * as path from 'path';
import { Record } from 'jsforce';

import { parseValue, serializeValue } from '../engine/jsonValues';
import { ownerOfRecord, RecordOwner } from '../engine/ownerResolver';
import { chunks, IN_CHUNK_SIZE, inList, queryAll, quote } from '../engine/soqlQueries';
import type { RecordDefinition } from './registry';
import {
  describeUserFilter,
  existingUserFilters,
  PREFERENCE_NAME_MAX_LENGTH,
  PREFERENCE_OBJECT,
  USER_FILTER_TYPE,
  UserFilterKey,
  userFilterKey,
  warnMissingGrids,
} from './userFilter';

export const FILTER_LINK_TYPE = 'Quick Filter Link';

/** One Quick Filter Link export file. */
export type FilterLinkFile = {
  /** GridMate names the link after its User Filter. */
  name: string;
  objectApiName: string;
  /** Developer name of the grid the link shows on. */
  gridName: string;
  owner?: RecordOwner;
  /** The auto-refresh setting, `{"refreshDelay":"3"}`, or empty. */
  value?: unknown;
  /** The User Filter the link opens, found by its key on import. */
  userFilter: UserFilterKey;
};

/** Object + grid name + User Filter Id + owner Id: GridMate keeps one link per User Filter, grid and user. */
function linkKey(objectApiName: string, gridName: string, targetId: string, ownerId: string): string {
  return JSON.stringify([objectApiName, gridName || '', targetId.slice(0, 15), ownerId.slice(0, 15)]);
}

export const FILTER_LINK: RecordDefinition<FilterLinkFile> = {
  label: 'Filter Link',
  object: PREFERENCE_OBJECT,
  folder: 'filterlinks',
  fields: [
    'Id',
    'Name',
    'OwnerId',
    'Owner.Username',
    'gmpkg__xObject_Name__c',
    'gmpkg__xDataGrid_Name__c',
    'gmpkg__xPreference_Value__c',
    'gmpkg__xPreference_Target__c',
  ],
  nameField: 'Name',
  typeCondition: `gmpkg__xPeference_Type__c = ${quote(FILTER_LINK_TYPE)}`,
  sortKey: (r) =>
    [r.gmpkg__xObject_Name__c, r.gmpkg__xDataGrid_Name__c, r.Name, r.Id].map((v) => String(v ?? '')).join('\u0000'),

  /** Each link names its User Filter by key. A link whose User Filter no longer exists is left out (GridMate hides it). */
  toFiles: async (conn, links, log) => {
    const targets = new Map<string, Record>();
    const targetIds = [...new Set(links.map((l) => String(l.gmpkg__xPreference_Target__c ?? '')).filter(Boolean))];
    for (const chunk of chunks(targetIds, IN_CHUNK_SIZE)) {
      (
        await queryAll(
          conn,
          'SELECT Id, Name, gmpkg__xObject_Name__c, gmpkg__xDataGrid_Name__c, gmpkg__xPreference_Value__c ' +
            `FROM ${PREFERENCE_OBJECT} WHERE gmpkg__xPeference_Type__c = ${quote(USER_FILTER_TYPE)} ` +
            `AND Id IN ${inList(chunk)}`
        )
      ).forEach((r) => targets.set(String(r.Id).slice(0, 15), r));
    }

    const files: FilterLinkFile[] = [];
    for (const r of links) {
      const target = targets.get(String(r.gmpkg__xPreference_Target__c ?? '').slice(0, 15));
      if (!target) {
        log.warn(
          `Filter Link "${String(r.Name)}" on grid ${String(r.gmpkg__xDataGrid_Name__c)} skipped: its User Filter ` +
            `(${String(r.gmpkg__xPreference_Target__c ?? 'none')}) doesn't exist`
        );
        continue;
      }
      files.push({
        name: String(r.Name),
        objectApiName: String(r.gmpkg__xObject_Name__c ?? ''),
        gridName: String(r.gmpkg__xDataGrid_Name__c ?? ''),
        owner: ownerOfRecord(r),
        value: parseValue(r.gmpkg__xPreference_Value__c),
        userFilter: {
          name: String(target.Name),
          objectApiName: String(target.gmpkg__xObject_Name__c ?? ''),
          gridName: String(target.gmpkg__xDataGrid_Name__c ?? ''),
          value: parseValue(target.gmpkg__xPreference_Value__c),
        },
      });
    }
    return files;
  },

  filePath: (directory, link, namer) =>
    namer.claim(path.join(directory, 'filterlinks'), [link.objectApiName, link.gridName, link.name].join('.')),

  isFile: (content): content is FilterLinkFile => {
    const l = content as FilterLinkFile | undefined;
    return Boolean(l?.objectApiName && l.gridName && l.userFilter?.name && l.userFilter.objectApiName);
  },

  describe: (link) =>
    `Filter Link "${link.name || link.userFilter.name}" (${link.objectApiName}, grid ${link.gridName})`,

  /**
   * Each link's User Filter must already be in the org: it is found by key and its Id becomes the link's target. A link
   * with the same object, grid, User Filter and owner is updated rather than duplicated.
   */
  planImport: async (conn, links, log) => {
    await warnMissingGrids(conn, [...new Set(links.map((l) => l.gridName))], log, 'Filter Links');
    const filterIds = await existingUserFilters(conn, [...new Set(links.map((l) => l.userFilter.objectApiName))]);

    const existing = new Map<string, string>();
    for (const chunk of chunks([...new Set(links.map((l) => l.objectApiName))], IN_CHUNK_SIZE)) {
      (
        await queryAll(
          conn,
          'SELECT Id, OwnerId, gmpkg__xObject_Name__c, gmpkg__xDataGrid_Name__c, gmpkg__xPreference_Target__c ' +
            `FROM ${PREFERENCE_OBJECT} WHERE gmpkg__xPeference_Type__c = ${quote(FILTER_LINK_TYPE)} ` +
            `AND gmpkg__xObject_Name__c IN ${inList(chunk)} ORDER BY CreatedDate, Id`
        )
      ).forEach((r) => {
        const key = linkKey(
          String(r.gmpkg__xObject_Name__c ?? ''),
          String(r.gmpkg__xDataGrid_Name__c ?? ''),
          String(r.gmpkg__xPreference_Target__c ?? ''),
          String(r.OwnerId)
        );
        if (!existing.has(key)) existing.set(key, String(r.Id));
      });
    }

    return (link, ownerId) => {
      const targetId = filterIds.get(userFilterKey(link.userFilter));
      if (!targetId) return { skip: `its User Filter ${describeUserFilter(link.userFilter)} isn't in the org` };

      const key = linkKey(link.objectApiName, link.gridName, targetId, ownerId);
      return {
        key,
        existingId: existing.get(key),
        record: {
          Name: (link.name || link.userFilter.name).slice(0, PREFERENCE_NAME_MAX_LENGTH),
          gmpkg__xPeference_Type__c: FILTER_LINK_TYPE,
          gmpkg__xObject_Name__c: link.objectApiName,
          gmpkg__xDataGrid_Name__c: link.gridName,
          gmpkg__xPreference_Target__c: targetId,
          gmpkg__xPreference_Value__c: serializeValue(link.value),
        },
      };
    };
  },
};
