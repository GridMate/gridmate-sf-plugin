/* eslint-disable no-await-in-loop */
/* eslint-disable camelcase */
import * as fs from 'fs';
import * as path from 'path';
import { Record } from 'jsforce';

/**
 * User Filters and Quick Filter Links: gmpkg__xDataGrid_Preference__c records, export files and import.
 *
 * A User Filter (type "User Filter") holds criteria in gmpkg__xPreference_Value__c. With no grid name it is global:
 * GridMate shows it on every grid of its object. A Quick Filter Link (type "Quick Filter Link") puts a User Filter on
 * one grid: gmpkg__xPreference_Target__c is the User Filter's Id, its Name is the User Filter's name and its value
 * holds the auto-refresh setting (`{"refreshDelay":"3"}`, or empty). GridMate keeps one link per User Filter and grid,
 * showing the current user's own links first.
 */

export const PREFERENCE_OBJECT = 'gmpkg__xDataGrid_Preference__c';
export const USER_GRID_OBJECT = 'gmpkg__xUser_Grid__c';
export const USER_FILTER_TYPE = 'User Filter';
export const FILTER_LINK_TYPE = 'Quick Filter Link';

/** Sub-directories of an export directory. `usergrid import` doesn't read grid files from them. */
export const USER_FILTERS_FOLDER = 'userfilters';
export const FILTER_LINKS_FOLDER = 'filterlinks';

const DML_CHUNK_SIZE = 200;
const IN_CHUNK_SIZE = 200;
const NAME_MAX_LENGTH = 80;
const FETCH = { autoFetch: true, maxFetch: 100_000 };

export type PreferenceOwner = { Id?: string; username?: string };

/** One User Filter export file. */
export type UserFilterFile = {
  name: string;
  objectApiName: string;
  /** Developer name of the grid. Empty for a global User Filter. */
  gridName?: string;
  description?: string;
  owner?: PreferenceOwner;
  /** The criteria, as GridMate stores them in gmpkg__xPreference_Value__c. */
  value: unknown;
};

/** What identifies a User Filter in an org: an import updates the one with the same key, or creates it. */
export type UserFilterKey = Pick<UserFilterFile, 'name' | 'objectApiName' | 'gridName' | 'value'>;

/** One Quick Filter Link export file. */
export type FilterLinkFile = {
  /** GridMate names the link after its User Filter. */
  name: string;
  objectApiName: string;
  /** Developer name of the grid the link shows on. */
  gridName: string;
  owner?: PreferenceOwner;
  /** The auto-refresh setting, `{"refreshDelay":"3"}`, or empty. */
  value?: unknown;
  /** The User Filter the link opens, found by its key on import. */
  userFilter: UserFilterKey;
};

/** Which records an export reads. */
export type Selection =
  /** The records a SOQL query on gmpkg__xDataGrid_Preference__c returns (only those of the exported type are kept). */
  | { kind: 'query'; soql: string }
  | { kind: 'object'; objectApiName: string }
  | { kind: 'all' }
  /**
   * The records of these grids. With `withGlobal`, also the global User Filters of their objects, which GridMate
   * shows on them.
   */
  | { kind: 'grids'; grids: Array<{ name: string; objectApiName: string }>; withGlobal?: boolean };

/** The part of a jsforce connection the preferences need. */
export type PreferenceConnection = {
  query(soql: string, options?: object): Promise<{ records: Record[] }>;
  insert(type: string, records: Record[]): Promise<SaveResult[]>;
  update(type: string, records: Record[]): Promise<SaveResult[]>;
  identity(): Promise<{ user_id: string }>;
};

type SaveResult = { success: boolean; id?: string; errors?: unknown };

export type Logger = { info(message: string): void; warn(message: string): void };

export type ImportSummary = { created: number; updated: number; failed: number; skipped: number };

// ---------------------------------------------------------------------------
// Values and keys
// ---------------------------------------------------------------------------

/** A SOQL string literal. */
export const quote = (value: string): string => `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

/** A stored value as JSON, or the text itself when it isn't JSON. */
export function parseValue(raw: unknown): unknown {
  if (raw === null || raw === undefined || raw === '') return null;
  try {
    return JSON.parse(String(raw));
  } catch {
    return String(raw);
  }
}

/** A value as GridMate stores it: text stays as is, anything else is written as JSON. */
export function serializeValue(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  return typeof value === 'string' ? value : JSON.stringify(value);
}

/** JSON with sorted keys, so that two values differing only in key order or spacing compare equal. */
export function canonicalValue(value: unknown): string {
  const sort = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(sort);
    if (v && typeof v === 'object') {
      return Object.fromEntries(
        Object.keys(v)
          .sort()
          .map((k) => [k, sort((v as { [k: string]: unknown })[k])])
      );
    }
    return v;
  };
  const parsed = typeof value === 'string' ? parseValue(value) : value;
  return JSON.stringify(sort(parsed ?? null));
}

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

/** Object + grid name + User Filter Id + owner Id: GridMate keeps one link per User Filter, grid and user. */
function linkKey(objectApiName: string, gridName: string, targetId: string, ownerId: string): string {
  return JSON.stringify([objectApiName, gridName || '', targetId.slice(0, 15), ownerId.slice(0, 15)]);
}

function ownerOf(record: Record): PreferenceOwner {
  return { Id: String(record.OwnerId), username: String((record.Owner as Record)?.Username ?? '') };
}

// ---------------------------------------------------------------------------
// Files
// ---------------------------------------------------------------------------

/** A file name from a record name: characters that paths can't hold become `_`. */
export function safeFileName(name: string): string {
  // eslint-disable-next-line no-control-regex
  const cleaned = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim();
  return (cleaned.replace(/^\.+/, '_') || '_').slice(0, 100);
}

/**
 * Hands out file paths, adding " (2)", " (3)"… when a path is already taken in this run. Paths are compared without
 * case, as macOS and Windows do.
 */
export class FileNamer {
  private readonly used = new Set<string>();

  public claim(directory: string, name: string): string {
    const base = safeFileName(name);
    for (let i = 1; ; i++) {
      const file = path.join(directory, `${i === 1 ? base : `${base} (${i})`}.json`);
      if (!this.used.has(file.toLowerCase())) {
        this.used.add(file.toLowerCase());
        return file;
      }
    }
  }
}

/** `<root>/userfilters/<object>/[<grid>/]<name>.json`: global User Filters sit directly in the object folder. */
export function userFilterPath(root: string, filter: UserFilterFile, namer: FileNamer): string {
  const parts = [root, USER_FILTERS_FOLDER, safeFileName(filter.objectApiName)];
  if (filter.gridName) parts.push(safeFileName(filter.gridName));
  return namer.claim(path.join(...parts), filter.name);
}

/** `<root>/filterlinks/<object>/<grid>/<name>.json`. */
export function filterLinkPath(root: string, link: FilterLinkFile, namer: FileNamer): string {
  return namer.claim(
    path.join(root, FILTER_LINKS_FOLDER, safeFileName(link.objectApiName), safeFileName(link.gridName)),
    link.name
  );
}

export function writeJson(file: string, content: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(content, null, 2));
}

/** The .json files under `target`, sorted; `target` itself when it is a file. */
export function listJsonFiles(target: string): string[] {
  if (!fs.existsSync(target)) return [];
  if (!fs.statSync(target).isDirectory()) return [target];

  return fs
    .readdirSync(target)
    .sort()
    .flatMap((entry) => {
      const full = path.join(target, entry);
      if (fs.statSync(full).isDirectory()) return listJsonFiles(full);
      return full.endsWith('.json') ? [full] : [];
    });
}

/** The files an import reads: `<directory>/<folder>` when it exists (an export directory), else `<directory>`. */
export function importFiles(folder: string, file?: string, directory?: string): string[] {
  const files = file ? [file] : [];
  if (directory) {
    const nested = path.join(directory, folder);
    files.push(...listJsonFiles(fs.existsSync(nested) ? nested : directory));
  }
  return [...new Set(files)];
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

function chunks<T>(items: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < items.length; i += size) result.push(items.slice(i, i + size));
  return result;
}

const inList = (values: string[]): string => `(${values.map(quote).join(', ')})`;

async function queryAll(conn: PreferenceConnection, soql: string): Promise<Record[]> {
  return (await conn.query(soql, FETCH)).records;
}

/** Records of `type` for `selection`, each once, ordered by object, grid and name. */
async function queryPreferences(
  conn: PreferenceConnection,
  type: string,
  fields: string[],
  selection: Selection
): Promise<Record[]> {
  const select = `SELECT ${fields.join(', ')} FROM ${PREFERENCE_OBJECT} WHERE gmpkg__xPeference_Type__c = ${quote(
    type
  )}`;
  const conditions: string[] = [];

  if (selection.kind === 'all') conditions.push('');
  if (selection.kind === 'object') conditions.push(` AND gmpkg__xObject_Name__c = ${quote(selection.objectApiName)}`);
  if (selection.kind === 'query') {
    const ids = [...new Set((await queryAll(conn, selection.soql)).map((r) => String(r.Id)))];
    chunks(ids, IN_CHUNK_SIZE).forEach((c) => conditions.push(` AND Id IN ${inList(c)}`));
  }
  if (selection.kind === 'grids') {
    const names = [...new Set(selection.grids.map((g) => g.name))];
    chunks(names, IN_CHUNK_SIZE).forEach((c) => conditions.push(` AND gmpkg__xDataGrid_Name__c IN ${inList(c)}`));
    if (selection.withGlobal) {
      const objects = [...new Set(selection.grids.map((g) => g.objectApiName))];
      chunks(objects, IN_CHUNK_SIZE).forEach((c) =>
        conditions.push(` AND gmpkg__xDataGrid_Name__c = null AND gmpkg__xObject_Name__c IN ${inList(c)}`)
      );
    }
  }

  const byId = new Map<string, Record>();
  for (const condition of conditions) {
    (await queryAll(conn, `${select}${condition}`)).forEach((r) => byId.set(String(r.Id), r));
  }

  const sortKey = (r: Record): string =>
    [r.gmpkg__xObject_Name__c, r.gmpkg__xDataGrid_Name__c, r.Name, r.Id].map((v) => String(v ?? '')).join('\u0000');
  return [...byId.values()].sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
}

/** User Filters of `objects`, by key; the oldest when several share a key. */
async function existingUserFilters(conn: PreferenceConnection, objects: string[]): Promise<Map<string, string>> {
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

/** The grids among `names` that don't exist in the org. */
async function missingGrids(conn: PreferenceConnection, names: string[]): Promise<Set<string>> {
  const found = new Set<string>();
  for (const chunk of chunks(names, IN_CHUNK_SIZE)) {
    (
      await queryAll(
        conn,
        `SELECT gmpkg__Developer_Name__c FROM ${USER_GRID_OBJECT} WHERE gmpkg__Developer_Name__c IN ${inList(chunk)}`
      )
    ).forEach((r) => found.add(String(r.gmpkg__Developer_Name__c)));
  }
  return new Set(names.filter((n) => !found.has(n)));
}

/**
 * Owner Ids by username. The owner is `--owner`, else the file's username; without either the record is owned by the
 * user running the import, as for User Grids.
 */
class Owners {
  private readonly ids = new Map<string, string>();
  private runningUserId = '';

  public constructor(private readonly conn: PreferenceConnection, private readonly override?: string) {}

  public usernameOf(owner?: PreferenceOwner): string {
    return this.override || owner?.username || '';
  }

  public async load(owners: Array<PreferenceOwner | undefined>, needRunningUser = false): Promise<void> {
    const usernames = [...new Set(owners.map((o) => this.usernameOf(o)).filter(Boolean))];
    for (const chunk of chunks(usernames, IN_CHUNK_SIZE)) {
      (await queryAll(this.conn, `SELECT Id, Username FROM User WHERE Username IN ${inList(chunk)}`)).forEach((u) =>
        this.ids.set(String(u.Username).toLowerCase(), String(u.Id))
      );
    }
    if (needRunningUser) this.runningUserId = (await this.conn.identity()).user_id;
  }

  /** The owner Id; `undefined` when the record keeps the running user; throws when the username isn't in the org. */
  public idOf(owner?: PreferenceOwner): string | undefined {
    const username = this.usernameOf(owner);
    if (!username) return undefined;
    const id = this.ids.get(username.toLowerCase());
    if (!id) throw new Error(`owner ${username} doesn't exist in the org`);
    return id;
  }

  /** The Id of the user who will own the record. */
  public effectiveIdOf(owner?: PreferenceOwner): string {
    return this.idOf(owner) ?? this.runningUserId;
  }
}

type Pending = { label: string; record: Record };

/**
 * Inserts and updates in chunks, warning about each record that failed, and adds the outcome to `summary`.
 */
async function save(
  conn: PreferenceConnection,
  toInsert: Pending[],
  toUpdate: Pending[],
  log: Logger,
  summary: ImportSummary
): Promise<void> {
  const failed = new Set<Pending>();
  const run = async (items: Pending[], insert: boolean): Promise<void> => {
    for (const chunk of chunks(items, DML_CHUNK_SIZE)) {
      const records = chunk.map((c) => c.record);
      const results = insert
        ? await conn.insert(PREFERENCE_OBJECT, records)
        : await conn.update(PREFERENCE_OBJECT, records);
      results.forEach((result, n) => {
        if (result.success) return;
        failed.add(chunk[n]);
        log.warn(`${chunk[n].label} not saved: ${JSON.stringify(result.errors ?? [])}`);
      });
    }
  };
  await run(toInsert, true);
  await run(toUpdate, false);

  summary.created += toInsert.filter((p) => !failed.has(p)).length;
  summary.updated += toUpdate.filter((p) => !failed.has(p)).length;
  summary.failed += failed.size;
}

function readJson<T>(file: string, log: Logger, isValid: (content: T) => boolean, kind: string): T | undefined {
  try {
    const content = JSON.parse(fs.readFileSync(file, 'utf8')) as T;
    if (isValid(content)) return content;
  } catch {
    // reported below
  }
  log.warn(`${file} is not a ${kind} file; skipped`);
  return undefined;
}

const describeFilter = (f: UserFilterKey): string =>
  `"${f.name}" (${f.objectApiName}${f.gridName ? `, grid ${f.gridName}` : ', global'})`;

// ---------------------------------------------------------------------------
// User Filters
// ---------------------------------------------------------------------------

const USER_FILTER_FIELDS = [
  'Id',
  'Name',
  'OwnerId',
  'Owner.Username',
  'gmpkg__xObject_Name__c',
  'gmpkg__xDataGrid_Name__c',
  'gmpkg__xPreference_Value__c',
  'gmpkg__xPreference_Description__c',
];

/** Writes one file per User Filter of `selection` under `<directory>/userfilters`; returns the files. */
export async function exportUserFilters(
  conn: PreferenceConnection,
  selection: Selection,
  directory: string
): Promise<string[]> {
  const namer = new FileNamer();
  return (await queryPreferences(conn, USER_FILTER_TYPE, USER_FILTER_FIELDS, selection)).map((r) => {
    const filter: UserFilterFile = {
      name: String(r.Name),
      objectApiName: String(r.gmpkg__xObject_Name__c ?? ''),
      gridName: String(r.gmpkg__xDataGrid_Name__c ?? ''),
      description: (r.gmpkg__xPreference_Description__c as string) ?? '',
      owner: ownerOf(r),
      value: parseValue(r.gmpkg__xPreference_Value__c),
    };
    const file = userFilterPath(directory, filter, namer);
    writeJson(file, filter);
    return file;
  });
}

/**
 * Upserts the User Filters of `files`, matched on name + object + grid name + value. A User Filter whose grid isn't in
 * the org is imported anyway, with a warning; global ones (no grid name) aren't checked.
 */
export async function importUserFilters(
  conn: PreferenceConnection,
  files: string[],
  log: Logger,
  ownerOverride?: string
): Promise<ImportSummary> {
  const summary: ImportSummary = { created: 0, updated: 0, failed: 0, skipped: 0 };

  const filters: UserFilterFile[] = [];
  const seen = new Set<string>();
  for (const file of files) {
    const filter = readJson<UserFilterFile>(
      file,
      log,
      (f) => Boolean(f?.name && f.objectApiName && 'value' in f),
      'User Filter'
    );
    if (!filter) {
      summary.skipped++;
      continue;
    }
    const key = userFilterKey(filter);
    if (seen.has(key)) {
      log.warn(`${file}: same User Filter as another file ${describeFilter(filter)}; skipped`);
      summary.skipped++;
      continue;
    }
    seen.add(key);
    filters.push(filter);
  }
  if (filters.length === 0) return summary;

  const owners = new Owners(conn, ownerOverride);
  await owners.load(filters.map((f) => f.owner));

  const missing = await missingGrids(conn, [...new Set(filters.map((f) => f.gridName).filter(Boolean))]);
  missing.forEach((g) => log.warn(`Grid ${g} doesn't exist in the org: its User Filters are imported anyway`));

  const existing = await existingUserFilters(conn, [...new Set(filters.map((f) => f.objectApiName))]);
  const toInsert: Pending[] = [];
  const toUpdate: Pending[] = [];

  for (const filter of filters) {
    const label = `User Filter ${describeFilter(filter)}`;
    let ownerId: string | undefined;
    try {
      ownerId = owners.idOf(filter.owner);
    } catch (e) {
      log.warn(`${label} not saved: ${(e as Error).message}`);
      summary.failed++;
      continue;
    }

    const record: Record = {
      Name: filter.name.slice(0, NAME_MAX_LENGTH),
      gmpkg__xPeference_Type__c: USER_FILTER_TYPE,
      gmpkg__xObject_Name__c: filter.objectApiName,
      gmpkg__xDataGrid_Name__c: filter.gridName || null,
      gmpkg__xPreference_Value__c: serializeValue(filter.value),
      gmpkg__xPreference_Description__c: filter.description || null,
      ...(ownerId ? { OwnerId: ownerId } : {}),
    };
    const id = existing.get(userFilterKey(filter));
    if (id) toUpdate.push({ label, record: { ...record, Id: id } });
    else toInsert.push({ label, record });
  }

  await save(conn, toInsert, toUpdate, log, summary);

  log.info(
    `User Filters: ${summary.created} created, ${summary.updated} updated, ${summary.failed} failed, ` +
      `${summary.skipped} skipped`
  );
  return summary;
}

// ---------------------------------------------------------------------------
// Quick Filter Links
// ---------------------------------------------------------------------------

const FILTER_LINK_FIELDS = [
  'Id',
  'Name',
  'OwnerId',
  'Owner.Username',
  'gmpkg__xObject_Name__c',
  'gmpkg__xDataGrid_Name__c',
  'gmpkg__xPreference_Value__c',
  'gmpkg__xPreference_Target__c',
];

/**
 * Writes one file per Quick Filter Link of `selection` under `<directory>/filterlinks`; returns the files. Each file
 * names its User Filter by key, since the Id differs in another org. A link whose User Filter no longer exists is
 * skipped (GridMate doesn't show it either).
 */
export async function exportFilterLinks(
  conn: PreferenceConnection,
  selection: Selection,
  directory: string,
  log: Logger
): Promise<string[]> {
  const links = await queryPreferences(conn, FILTER_LINK_TYPE, FILTER_LINK_FIELDS, selection);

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

  const namer = new FileNamer();
  const files: string[] = [];
  for (const r of links) {
    const target = targets.get(String(r.gmpkg__xPreference_Target__c ?? '').slice(0, 15));
    if (!target) {
      log.warn(
        `Filter Link "${String(r.Name)}" on grid ${String(r.gmpkg__xDataGrid_Name__c)} skipped: its User Filter ` +
          `(${String(r.gmpkg__xPreference_Target__c ?? 'none')}) doesn't exist`
      );
      continue;
    }

    const link: FilterLinkFile = {
      name: String(r.Name),
      objectApiName: String(r.gmpkg__xObject_Name__c ?? ''),
      gridName: String(r.gmpkg__xDataGrid_Name__c ?? ''),
      owner: ownerOf(r),
      value: parseValue(r.gmpkg__xPreference_Value__c),
      userFilter: {
        name: String(target.Name),
        objectApiName: String(target.gmpkg__xObject_Name__c ?? ''),
        gridName: String(target.gmpkg__xDataGrid_Name__c ?? ''),
        value: parseValue(target.gmpkg__xPreference_Value__c),
      },
    };
    const file = filterLinkPath(directory, link, namer);
    writeJson(file, link);
    files.push(file);
  }
  return files;
}

/**
 * Creates or updates the Quick Filter Links of `files`. Each link's User Filter must already be in the org: it is found
 * by key (name + object + grid name + value) and its Id set as the link's target; a link whose User Filter isn't found
 * is skipped. A link with the same object, grid, User Filter and owner is updated rather than duplicated.
 */
export async function importFilterLinks(
  conn: PreferenceConnection,
  files: string[],
  log: Logger,
  ownerOverride?: string
): Promise<ImportSummary> {
  const summary: ImportSummary = { created: 0, updated: 0, failed: 0, skipped: 0 };

  const links: FilterLinkFile[] = [];
  for (const file of files) {
    const link = readJson<FilterLinkFile>(
      file,
      log,
      (l) => Boolean(l?.objectApiName && l.gridName && l.userFilter?.name && l.userFilter.objectApiName),
      'Filter Link'
    );
    if (link) links.push(link);
    else summary.skipped++;
  }
  if (links.length === 0) return summary;

  const owners = new Owners(conn, ownerOverride);
  await owners.load(
    links.map((l) => l.owner),
    true
  );

  const missing = await missingGrids(conn, [...new Set(links.map((l) => l.gridName))]);
  missing.forEach((g) => log.warn(`Grid ${g} doesn't exist in the org: its Filter Links are imported anyway`));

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

  const toInsert: Pending[] = [];
  const toUpdate: Pending[] = [];
  const planned = new Set<string>();

  for (const link of links) {
    const label = `Filter Link "${link.name || link.userFilter.name}" (${link.objectApiName}, grid ${link.gridName})`;

    const targetId = filterIds.get(userFilterKey(link.userFilter));
    if (!targetId) {
      log.warn(`${label} skipped: its User Filter ${describeFilter(link.userFilter)} isn't in the org`);
      summary.skipped++;
      continue;
    }

    let ownerId: string | undefined;
    try {
      ownerId = owners.idOf(link.owner);
    } catch (e) {
      log.warn(`${label} not saved: ${(e as Error).message}`);
      summary.failed++;
      continue;
    }

    const key = linkKey(link.objectApiName, link.gridName, targetId, owners.effectiveIdOf(link.owner));
    if (planned.has(key)) {
      log.warn(`${label} skipped: same link as another file`);
      summary.skipped++;
      continue;
    }
    planned.add(key);

    const record: Record = {
      Name: (link.name || link.userFilter.name).slice(0, NAME_MAX_LENGTH),
      gmpkg__xPeference_Type__c: FILTER_LINK_TYPE,
      gmpkg__xObject_Name__c: link.objectApiName,
      gmpkg__xDataGrid_Name__c: link.gridName,
      gmpkg__xPreference_Target__c: targetId,
      gmpkg__xPreference_Value__c: serializeValue(link.value),
      ...(ownerId ? { OwnerId: ownerId } : {}),
    };
    const id = existing.get(key);
    if (id) toUpdate.push({ label, record: { ...record, Id: id } });
    else toInsert.push({ label, record });
  }

  await save(conn, toInsert, toUpdate, log, summary);

  log.info(
    `Filter Links: ${summary.created} created, ${summary.updated} updated, ${summary.failed} failed, ` +
      `${summary.skipped} skipped`
  );
  return summary;
}

/**
 * The selection of an export command: exactly one of --query, --object and --all.
 *
 * @returns the selection, or the error to show
 */
export function selectionFromFlags(flags: { query?: string; object?: string; all?: boolean }): Selection | string {
  const given = [flags.query, flags.object, flags.all].filter(Boolean).length;
  if (given !== 1) return 'Give exactly one of --query, --object and --all';
  if (flags.query) return { kind: 'query', soql: flags.query };
  if (flags.object) return { kind: 'object', objectApiName: flags.object };
  return { kind: 'all' };
}
