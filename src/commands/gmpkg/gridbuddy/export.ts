/* eslint-disable class-methods-use-this */
/* eslint-disable no-await-in-loop */
/* eslint-disable camelcase */
import * as path from 'path';
import * as fs from 'fs';

import { SfCommand, Flags } from '@salesforce/sf-plugins-core';
import { Messages } from '@salesforce/core';
import { Record } from 'jsforce';

import type { GbFilter, GridBuddyExportFile, JsonObject } from './migrate';

Messages.importMessagesDirectory(__dirname);
const messages = Messages.loadMessages('gmpkg', 'gmpkg.gridbuddy.export');

const SETTINGS_OBJECT = 'GBLite__GridBuddySettings__c';
const GLOBAL_META_OBJECT = 'GBLite__GB_Global_Meta__c';
const SETTINGS_FIELDS =
  'Id, Name, OwnerId, Owner.Username, Owner.Name, GBLite__Grid_Name__c, GBLite__Default_Definition__c, GBLite__Definition__c';
const CHUNK_SIZE = 100;

export type GridBuddyExportResult = { files: string[] };

export default class GridBuddyExport extends SfCommand<GridBuddyExportResult> {
  public static readonly summary = messages.getMessage('summary');
  public static readonly description = messages.getMessage('description');
  public static readonly examples = messages.getMessages('examples');

  public static readonly flags = {
    'target-org': Flags.requiredOrg({
      summary: messages.getMessage('flags.targetOrg.summary'),
      required: true,
    }),

    name: Flags.string({
      summary: messages.getMessage('flags.name.summary'),
      char: 'n',
      required: false,
    }),

    query: Flags.string({
      summary: messages.getMessage('flags.query.summary'),
      char: 'q',
      required: false,
    }),

    directory: Flags.string({
      summary: messages.getMessage('flags.directory.summary'),
      char: 'd',
      required: true,
    }),

    'api-version': Flags.orgApiVersion({
      summary: messages.getMessage('flags.orgApiVersion.summary'),
      required: true,
    }),
  };

  public async run(): Promise<GridBuddyExportResult> {
    const { flags } = await this.parse(GridBuddyExport);
    const conn = flags['target-org'].getConnection(flags['api-version']);

    const query = async (soql: string): Promise<Record[]> =>
      (await conn.query(soql, { autoFetch: true, maxFetch: 1_000_000 })).records;

    // Which grids
    let gridNames: string[] | undefined;
    if (flags.name) {
      gridNames = flags.name
        .split(',')
        .map((n) => n.trim())
        .filter(Boolean);
    }
    if (flags.query) {
      const ids = (await query(flags.query)).map((r) => String(r.Id));
      const names = new Set(gridNames ?? []);
      for (const chunk of this.chunks(ids)) {
        const records = await query(
          `SELECT GBLite__Grid_Name__c FROM ${SETTINGS_OBJECT} WHERE Id IN (${chunk
            .map((v) => this.soqlString(v))
            .join(',')})`
        );
        records.forEach((r) => names.add(String(r.GBLite__Grid_Name__c)));
      }
      gridNames = [...names];
    }

    const byNames = async (isDefinition: boolean): Promise<Record[]> => {
      const base = `SELECT ${SETTINGS_FIELDS} FROM ${SETTINGS_OBJECT} WHERE GBLite__Default_Definition__c = ${String(
        isDefinition
      )}`;
      if (!gridNames) return query(base);

      let records: Record[] = [];
      for (const chunk of this.chunks(gridNames)) {
        records = records.concat(
          await query(`${base} AND GBLite__Grid_Name__c IN (${chunk.map((v) => this.soqlString(v)).join(',')})`)
        );
      }
      return records;
    };

    const definitions = await byNames(true);
    if (definitions.length === 0) {
      this.warn('No GridBuddy grid definition found.');
      return { files: [] };
    }
    if (gridNames) {
      const found = new Set(definitions.map((d) => String(d.GBLite__Grid_Name__c)));
      gridNames.filter((n) => !found.has(n)).forEach((n) => this.warn(`No GridBuddy grid named "${n}".`));
    }

    gridNames = [...new Set(definitions.map((d) => String(d.GBLite__Grid_Name__c)))];
    const userRecords = await byNames(false);
    const globalMeta = await this.queryGlobalMeta(conn, query, definitions);

    // Several definitions with the same grid name each become their own grid, with a version suffix (§2 #9, #14).
    const byGrid = new Map<string, Record[]>();
    definitions.forEach((d) =>
      byGrid.set(String(d.GBLite__Grid_Name__c), [...(byGrid.get(String(d.GBLite__Grid_Name__c)) ?? []), d])
    );

    this.progress.start(0, {}, { title: 'Export progress' });
    this.progress.setTotal(definitions.length);

    const files: string[] = [];
    for (const [gridName, records] of byGrid) {
      const parsed = records.map((r) => ({
        record: r,
        def: this.parseJsonProp<JsonObject>(r.GBLite__Definition__c, {}),
      }));
      const versions = parsed.map((p) => String(p.def.Grid_Version ?? ''));
      const distinctVersions = new Set(versions).size === versions.length && versions.every(Boolean);

      const savedFilters = userRecords
        .filter((u) => u.GBLite__Grid_Name__c === gridName)
        .flatMap((u) =>
          this.parseJsonProp<GbFilter[]>(
            this.parseJsonProp<JsonObject>(u.GBLite__Definition__c, {}).SavedFilters,
            []
          ).map((filter) => ({
            recordId: String(u.Id),
            ownerId: u.OwnerId as string,
            ownerName: (u.Owner as JsonObject | undefined)?.Name as string | undefined,
            filter,
          }))
        );

      for (const { record, def } of parsed) {
        if (!def.Parent_Object_Name) {
          this.warn(`Skipped ${String(record.Name)} (${gridName}): its definition has no Parent_Object_Name.`);
          continue;
        }

        const versionSuffix =
          records.length > 1 ? (distinctVersions ? `v${String(def.Grid_Version)}` : String(record.Name)) : undefined;
        const owner = record.Owner as JsonObject | undefined;

        const output: GridBuddyExportFile = {
          Id: String(record.Id),
          Name: String(record.Name),
          GBLite__Grid_Name__c: gridName,
          OwnerId: record.OwnerId as string,
          Owner: owner ? { Username: owner.Username as string, Name: owner.Name as string } : undefined,
          versionSuffix,
          GBLite__Definition__c: def,
          userFilters: savedFilters,
          globalMeta: globalMeta.filter((m) => JSON.stringify(def.actions ?? '').includes(String(m.Id).slice(0, 15))),
        };

        const file = path.join(
          flags.directory,
          this.fileSafe(String(def.Parent_Object_Name)),
          `${this.fileSafe(gridName)}${versionSuffix ? `_${this.fileSafe(versionSuffix)}` : ''}.json`
        );
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, JSON.stringify(output, null, 2));
        files.push(file);
        this.progress.update(files.length);
      }
    }

    this.progress.finish();
    this.log(`Exported ${files.length} GridBuddy grid(s) to ${flags.directory}`);
    return { files };
  }

  private soqlString(value: string): string {
    return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
  }

  private chunks<T>(items: T[], size = CHUNK_SIZE): T[][] {
    const result: T[][] = [];
    for (let i = 0; i < items.length; i += size) result.push(items.slice(i, i + size));
    return result;
  }

  /** Characters that are not safe in a file name. */
  private fileSafe(name: string): string {
    return name.replace(/[/\\:*?"<>|]+/g, '_').trim();
  }

  /** Global Meta records (actions) that the definitions reference by Id. */
  private async queryGlobalMeta(
    conn: { describe(name: string): Promise<{ keyPrefix?: string | null; fields: Array<{ name: string }> }> },
    query: (soql: string) => Promise<Record[]>,
    definitions: Record[]
  ): Promise<JsonObject[]> {
    let describe;
    try {
      describe = await conn.describe(GLOBAL_META_OBJECT);
    } catch {
      return [];
    }
    if (!describe.keyPrefix) return [];

    const idPattern = new RegExp(`\\b${describe.keyPrefix}[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?\\b`, 'g');
    const ids = new Set<string>();
    for (const d of definitions) {
      const actions = JSON.stringify(this.parseJsonProp<JsonObject>(d.GBLite__Definition__c, {}).actions ?? '');
      (actions.match(idPattern) ?? []).forEach((id) => ids.add(id));
    }
    if (ids.size === 0) return [];

    const fields = describe.fields.map((f) => f.name).join(', ');
    let records: Record[] = [];
    for (const chunk of this.chunks([...ids])) {
      records = records.concat(
        await query(
          `SELECT ${fields} FROM ${GLOBAL_META_OBJECT} WHERE Id IN (${chunk.map((v) => this.soqlString(v)).join(',')})`
        )
      );
    }
    return records.map(({ attributes, ...rest }) => rest); // eslint-disable-line @typescript-eslint/no-unused-vars
  }

  /** Parses a JSON-string property; GridBuddy stores definitions and most nested settings as strings. */
  private parseJsonProp<T>(value: unknown, fallback: T): T {
    if (value === undefined || value === null || value === '') return fallback;
    if (typeof value !== 'string') return value as T;

    try {
      return (JSON.parse(value) as T) ?? fallback;
    } catch {
      return fallback;
    }
  }
}
