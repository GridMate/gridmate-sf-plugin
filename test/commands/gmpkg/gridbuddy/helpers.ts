/* eslint-disable camelcase */
/* eslint-disable @typescript-eslint/no-unsafe-assignment */
import * as fs from 'fs';
import * as path from 'path';
import { Config } from '@oclif/core';
import { test as base } from '@oclif/test';
import { DescribeSObjectResult, Field } from 'jsforce';
import GridBuddyMigrate, {
  ConversionResult,
  GridBuddyExportFile,
  Issue,
  IssueKind,
  JsonObject,
} from '../../../../src/commands/gmpkg/gridbuddy/migrate';

export function field(name: string, type = 'string', extra: Partial<Field> = {}): Field {
  return {
    name,
    type,
    label: name.replace(/__c$/, '').replace(/_/g, ' '),
    filterable: true,
    sortable: true,
    nameField: name === 'Name',
    length: 255,
    picklistValues: [],
    referenceTo: [],
    relationshipName: null,
    ...extra,
  } as unknown as Field;
}

export function picklist(name: string, values: string[], inactive: string[] = [], type = 'picklist'): Field {
  return field(name, type, {
    picklistValues: [
      ...values.map((value) => ({ value, label: value, active: true })),
      ...inactive.map((value) => ({ value, label: value, active: false })),
    ],
  });
}

export function lookup(name: string, referenceTo: string[], relationshipName: string): Field {
  return field(name, 'reference', { referenceTo, relationshipName });
}

export type ObjectSpec = {
  fields: Field[];
  childRelationships?: Array<{ childSObject: string; field: string; relationshipName: string }>;
  labelPlural?: string;
};

export type FakeConnection = { calls: string[]; describe$(objectName: string): Promise<DescribeSObjectResult> };

export function fakeConnection(objects: { [name: string]: ObjectSpec }): FakeConnection {
  const calls: string[] = [];
  return {
    calls,
    describe$(objectName: string): Promise<DescribeSObjectResult> {
      calls.push(objectName);
      const key = Object.keys(objects).find((k) => k.toLowerCase() === objectName.toLowerCase());
      if (!key) return Promise.reject(new Error(`INVALID_TYPE: ${objectName}`));

      const spec = objects[key];
      return Promise.resolve({
        name: key,
        label: key,
        labelPlural: spec.labelPlural ?? `${key}s`,
        keyPrefix: 'a00',
        fields: spec.fields,
        childRelationships: (spec.childRelationships ?? []).map((r) => ({ ...r, cascadeDelete: false })),
      } as unknown as DescribeSObjectResult);
    },
  };
}

/**
 * The migrate command, describing from `objects` instead of an org. Its conversion methods are private: tests call
 * them with `cmd['method'](…)`.
 */
export function migrateCommand(objects: { [name: string]: ObjectSpec } = {}): GridBuddyMigrate {
  const cmd = newCommand(GridBuddyMigrate);
  cmd['connection'] = fakeConnection(objects);
  return cmd;
}

/** `migrateCommand` with every object already described, for tests of the synchronous methods. */
export async function loadedMigrate(objects: { [name: string]: ObjectSpec }): Promise<GridBuddyMigrate> {
  const cmd = migrateCommand(objects);
  for (const name of Object.keys(objects)) await cmd['loadObject'](name); // eslint-disable-line no-await-in-loop
  return cmd;
}

/** The flags `--target-org` and `--api-version`, as both GridBuddy commands declare them. */
type OrgFlags = { flags: { 'target-org': { default?: unknown }; 'api-version': { default?: unknown } } };

/**
 * `test` from @oclif/test, with one more step: `.org(Command, connection)` makes the default `--target-org` of
 * `Command` an org whose connection is `connection`, so `.command([...])` runs it with no authorized org.
 */
export const test = base.register('org', (command: OrgFlags, connection: unknown) => {
  const flags = command.flags;
  let defaults: unknown[] = [];
  return {
    run(): void {
      defaults = [flags['target-org'].default, flags['api-version'].default];
      flags['target-org'].default = (): Promise<unknown> => Promise.resolve({ getConnection: (): unknown => connection });
      flags['api-version'].default = (): Promise<string> => Promise.resolve('59.0');
    },
    finally(): void {
      [flags['target-org'].default, flags['api-version'].default] = defaults;
    },
  };
});

export function newCommand<T extends new (argv: string[], config: Config) => InstanceType<T>>(
  command: T
): InstanceType<T> {
  return new command([], {} as Config);
}

export function issuesOf(result: ConversionResult, kind: IssueKind): Issue[] {
  return result.issues.filter((i) => i.kind === kind);
}

export function loadFixture(name: string): GridBuddyExportFile {
  return JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', `${name}.json`), 'utf8')) as GridBuddyExportFile;
}

const GB_TYPES: { [gb: string]: string } = {
  PICKLIST: 'picklist',
  MULTIPICKLIST: 'multipicklist',
  COMBOBOX: 'combobox',
  REFERENCE: 'reference',
  DATE: 'date',
  DATETIME: 'datetime',
  DOUBLE: 'double',
  CURRENCY: 'currency',
  BOOLEAN: 'boolean',
  EMAIL: 'email',
  TEXTAREA: 'textarea',
  STRING: 'string',
};

const STANDARD_LOOKUPS: { [field: string]: [string[], string] } = {
  OwnerId: [['User'], 'Owner'],
  CreatedById: [['User'], 'CreatedBy'],
  WhoId: [['Contact', 'Lead'], 'Who'],
  WhatId: [['Account', 'Summer_Program__c'], 'What'],
  RecordTypeId: [['RecordType'], 'RecordType'],
  AccountId: [['Account'], 'Account'],
};

/**
 * A schema consistent with a fixture: every field the fixture mentions exists, typed from GridBuddy's type suffix
 * (string when unknown), every picklist value it uses is active, and every child level links to the parent.
 * `overrides` replace fields by name, per object.
 */
export function schemaSpecFromFixture(
  file: GridBuddyExportFile,
  overrides: { [object: string]: Field[] } = {}
): { [name: string]: ObjectSpec } {
  const def = file.GBLite__Definition__c;
  const filters = [...(def.AdminFilters as JsonObject[]), ...file.userFilters.map((u) => u.filter)];
  const cmd = migrateCommand();
  const model = cmd['parseDefinition'](
    file.GBLite__Grid_Name__c,
    def,
    file.userFilters.map((u) => u.filter)
  );
  const objects = new Map<string, Map<string, { type: string; values: Set<string> }>>();

  const add = (object: string, name: string, type?: string, value?: unknown): void => {
    if (!objects.has(object)) objects.set(object, new Map());
    const fields = objects.get(object)!; // eslint-disable-line @typescript-eslint/no-non-null-assertion
    const current = fields.get(name) ?? { type: 'string', values: new Set<string>() };
    if (type) current.type = type;
    if (typeof value === 'string') value.split(',').forEach((v) => v.trim() && current.values.add(v.trim()));
    fields.set(name, current);
  };

  for (const object of ['User', 'RecordType', 'Lead', model.parentObject, ...model.levels.map((l) => l.object)]) {
    add(object, 'Id', 'id');
    add(object, 'Name');
    add(object, 'OwnerId', 'reference');
  }
  cmd['sortedFieldKeys'](def).forEach((k) => {
    const ref = cmd['parseFieldRef'](String(def[k]), false);
    if (ref) add(ref.object, ref.field);
  });
  for (const filter of filters) {
    for (const [key, value] of Object.entries(filter)) {
      const m = /^(FilterField|Order_By_Field|Group_By_Field)_(\d[a-j]?)$/.exec(key);
      const ref = m ? cmd['parseFieldRef'](String(value), true) : undefined;
      if (!m || !ref) continue;
      const type = GB_TYPES[String(ref.type)];
      const filterValue = m[1] === 'FilterField' ? filter[`FilterValue_${m[2]}`] : undefined;
      add(ref.object, ref.field, type, type?.includes('picklist') || type === 'combobox' ? filterValue : undefined);
    }
  }
  for (const rule of model.colorCoding) {
    const ref = cmd['parseFieldRef'](String(rule.governingField), false);
    if (ref) add(ref.object, ref.field, undefined, rule.value);
  }
  for (const level of model.levels) {
    if (level.kind === 'child' && level.link) add(level.object, level.link, 'reference');
  }

  const spec: { [name: string]: ObjectSpec } = {};
  for (const [object, fields] of objects) {
    spec[object] = {
      fields: [...fields.entries()].map(([name, f]) => {
        if (f.type === 'reference' || STANDARD_LOOKUPS[name]) {
          const level = model.levels.find((l) => l.object === object && l.link === name);
          if (level) return lookup(name, [model.parentObject], name.replace(/__c$/, '__r').replace(/Id$/, ''));
          const [targets, rel] = STANDARD_LOOKUPS[name] ?? [['User'], name.replace(/__c$/, '__r')];
          return lookup(name, targets, rel);
        }
        if (f.type.includes('picklist') || f.type === 'combobox') return picklist(name, [...f.values], [], f.type);
        return field(name, f.type, f.type === 'id' ? { filterable: true } : {});
      }),
    };
  }

  for (const [object, fields] of Object.entries(overrides)) {
    const existing = spec[object]?.fields ?? [];
    spec[object] = {
      ...spec[object],
      fields: [...existing.filter((f) => !fields.some((o) => o.name === f.name)), ...fields],
    };
  }

  const parent = spec[model.parentObject];
  parent.childRelationships = model.levels
    .filter((l) => l.kind === 'child' && l.link)
    .map((l) => ({
      childSObject: l.object,
      field: String(l.link),
      relationshipName: `${l.object.replace(/__c$/, '')}s`,
    }));

  return spec;
}

// ---------------------------------------------------------------------------
// Org records for `gridbuddy export`
// ---------------------------------------------------------------------------

const ID_LIST = /'((?:[^'\\]|\\.)*)'/g;

/** Values of the `IN (…)` list after `field`, unescaped. */
function inValues(soql: string, column: string): string[] | undefined {
  const match = new RegExp(`${column} IN \\(([^)]*)\\)`).exec(soql);
  if (!match) return undefined;
  return [...match[1].matchAll(ID_LIST)].map((m) => m[1].replace(/\\(.)/g, '$1'));
}

/**
 * The GBLite__GridBuddySettings__c records an export file came from: the admin definition, and one user record per
 * `recordId` holding that user's `SavedFilters`.
 */
export function settingsRecords(file: GridBuddyExportFile, overrides: JsonObject = {}): JsonObject[] {
  const definition = {
    Id: file.Id,
    Name: file.Name,
    OwnerId: file.OwnerId,
    Owner: file.Owner,
    GBLite__Grid_Name__c: file.GBLite__Grid_Name__c,
    GBLite__Default_Definition__c: true,
    GBLite__Definition__c: JSON.stringify({ ...file.GBLite__Definition__c, ...overrides }),
  };

  const users = new Map<string, JsonObject>();
  for (const saved of file.userFilters) {
    const user = users.get(saved.recordId) ?? {
      Id: saved.recordId,
      Name: `GB-U${users.size + 1}`,
      OwnerId: saved.ownerId,
      Owner: { Name: saved.ownerName },
      GBLite__Grid_Name__c: file.GBLite__Grid_Name__c,
      GBLite__Default_Definition__c: false,
      filters: [],
    };
    (user.filters as JsonObject[]).push(saved.filter);
    users.set(saved.recordId, user);
  }

  return [
    definition,
    ...[...users.values()].map(({ filters, ...user }) => ({
      ...user,
      GBLite__Definition__c: JSON.stringify({ SavedFilters: JSON.stringify(filters) }),
    })),
  ];
}

export type FakeOrg = {
  queries: string[];
  query(soql: string): Promise<{ records: JsonObject[] }>;
  describe(objectName: string): Promise<JsonObject>;
};

/**
 * A connection over GridBuddy settings and Global Meta records. It answers the SOQL `gridbuddy export` sends; any
 * other query (a `--query` flag) is answered from `custom`.
 */
export function fakeOrg(
  settings: JsonObject[],
  globalMeta?: JsonObject[],
  custom: { [soql: string]: JsonObject[] } = {}
): FakeOrg {
  const queries: string[] = [];
  const withAttributes = (records: JsonObject[]): JsonObject[] =>
    records.map((r) => ({ attributes: { type: 'SObject' }, ...r }));

  return {
    queries,
    query(soql: string): Promise<{ records: JsonObject[] }> {
      queries.push(soql);
      if (custom[soql]) return Promise.resolve({ records: withAttributes(custom[soql]) });

      if (soql.includes('FROM GBLite__GB_Global_Meta__c')) {
        const ids = inValues(soql, 'Id') ?? [];
        return Promise.resolve({
          records: withAttributes((globalMeta ?? []).filter((m) => ids.includes(String(m.Id)))),
        });
      }

      if (!soql.includes('FROM GBLite__GridBuddySettings__c')) return Promise.reject(new Error(`Unexpected: ${soql}`));

      const ids = inValues(soql, 'Id');
      const names = inValues(soql, 'GBLite__Grid_Name__c');
      const isDefinition = /Default_Definition__c = (true|false)/.exec(soql)?.[1];
      const records = settings.filter(
        (r) =>
          (!ids || ids.includes(String(r.Id))) &&
          (!names || names.includes(String(r.GBLite__Grid_Name__c))) &&
          (!isDefinition || String(r.GBLite__Default_Definition__c) === isDefinition)
      );
      return Promise.resolve({ records: withAttributes(records) });
    },
    describe(objectName: string): Promise<JsonObject> {
      if (objectName !== 'GBLite__GB_Global_Meta__c' || !globalMeta) {
        return Promise.reject(new Error(`INVALID_TYPE: ${objectName}`));
      }
      return Promise.resolve({
        name: objectName,
        keyPrefix: 'a0X',
        fields: [{ name: 'Id' }, { name: 'Name' }, { name: 'GBLite__Content__c' }],
      });
    },
  };
}
