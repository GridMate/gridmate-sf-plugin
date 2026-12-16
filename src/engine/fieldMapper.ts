/* eslint-disable no-await-in-loop */
/* eslint-disable @typescript-eslint/no-unsafe-member-access */
/* eslint-disable @typescript-eslint/no-unsafe-assignment */
/**
 * GM user components (User Kanban Board, User Calendar…): records converted to files and back with a field list, and
 * matched on Developer Name (unique in the package). A component's definition is its field list:
 * `componentDefinition()` makes the rest.
 */
import * as path from 'path';
import { Record } from 'jsforce';

import type { ImportPlanner, RecordDefinition } from '../definitions/registry';
import { parseValue, serializeValue } from './jsonValues';
import { RecordOwner } from './ownerResolver';
import { chunks, IN_CHUNK_SIZE, inList, queryAll } from './soqlQueries';

/** How a field is written in the file: text and numbers as they are, JSON parsed, checkboxes as booleans. */
export type FieldKind = 'text' | 'number' | 'json' | 'boolean';

/** A file key (`stage.field` is the key `field` of the `stage` object) and the field it holds. */
export type FieldSpec = { key: string; field: string; kind: FieldKind };

/** A component: its name in messages, object, folder, the keys a file must have, and its fields. */
export type ComponentSpec = {
  label: string;
  object: string;
  folder: string;
  required: string[];
  fields: FieldSpec[];
};

/** A component file. */
export type ComponentFile = {
  [key: string]: unknown;
  Id?: string;
  fullName: string;
  label: string;
  description?: string | null;
  createdDate?: string;
  createdById?: string;
  lastModifiedDate?: string;
  lastModifiedById?: string;
  owner?: RecordOwner;
};

/** The spec of `gmpkg__<name>__c` written under `key`. */
export const field = (key: string, name: string, kind: FieldKind = 'text'): FieldSpec => ({
  key,
  field: `gmpkg__${name}__c`,
  kind,
});

/** Developer Name and Name: every component has them. */
export const NAME_FIELDS: FieldSpec[] = [
  { key: 'fullName', field: 'gmpkg__Developer_Name__c', kind: 'text' },
  { key: 'label', field: 'Name', kind: 'text' },
];

const DEVELOPER_NAME = 'gmpkg__Developer_Name__c';

const AUDIT_FIELDS = [
  'Id',
  'OwnerId',
  'Owner.Username',
  'CreatedDate',
  'CreatedById',
  'LastModifiedDate',
  'LastModifiedById',
];

/** Keys written before the audit fields and the owner, as in User Grid files. */
const HEADER_KEYS = ['fullName', 'label', 'objectApiName', 'description'];

const getPath = (content: { [key: string]: unknown }, key: string): unknown =>
  key.split('.').reduce<unknown>((value, part) => (value as { [key: string]: unknown } | undefined)?.[part], content);

/** Whether the file has `key`, even set to null. */
function hasPath(content: { [key: string]: unknown }, key: string): boolean {
  const parts = key.split('.');
  const parent = parts.length > 1 ? getPath(content, parts.slice(0, -1).join('.')) : content;
  return Boolean(parent) && typeof parent === 'object' && parts[parts.length - 1] in parent;
}

function setPath(content: { [key: string]: unknown }, key: string, value: unknown): void {
  const parts = key.split('.');
  let target = content;
  for (const part of parts.slice(0, -1)) {
    target[part] ??= {};
    target = target[part] as { [key: string]: unknown };
  }
  target[parts[parts.length - 1]] = value;
}

function toFileValue(spec: FieldSpec, raw: unknown): unknown {
  if (spec.kind === 'boolean') return Boolean(raw);
  if (spec.kind === 'json') return parseValue(raw);
  return raw === undefined || raw === '' ? null : raw;
}

function toFieldValue(spec: FieldSpec, value: unknown): unknown {
  if (spec.kind === 'boolean') return value === true;
  if (spec.kind === 'json') return serializeValue(value);
  return value === undefined || value === '' ? null : value;
}

/** The file of a record. */
export function toFile(spec: ComponentSpec, record: Record): ComponentFile {
  const content: { [key: string]: unknown } = { Id: record.Id };
  const write = (fields: FieldSpec[]): void =>
    fields.forEach((f) => setPath(content, f.key, toFileValue(f, record[f.field])));
  const isHeader = (f: FieldSpec): boolean => HEADER_KEYS.includes(f.key);

  write(spec.fields.filter(isHeader));
  Object.assign(content, {
    createdDate: record.CreatedDate,
    createdById: record.CreatedById,
    lastModifiedDate: record.LastModifiedDate,
    lastModifiedById: record.LastModifiedById,
    owner: { Id: record.OwnerId, username: record.Owner?.Username },
  });
  write(spec.fields.filter((f) => !isHeader(f)));
  return content as ComponentFile;
}

/**
 * The fields of a file. A key the file leaves out leaves the field as it is on update (its default on insert); a key
 * set to null clears it.
 */
export function toRecord(spec: ComponentSpec, file: ComponentFile): Record {
  const record: Record = {};
  for (const f of spec.fields) {
    if (hasPath(file, f.key)) record[f.field] = toFieldValue(f, getPath(file, f.key));
  }
  return record;
}

/** The definition of a component: files at `<folder>/<Developer Name>.json`, matched on Developer Name. */
export function componentDefinition(spec: ComponentSpec): RecordDefinition<ComponentFile> {
  return {
    label: spec.label,
    object: spec.object,
    folder: spec.folder,
    fields: [...AUDIT_FIELDS, ...spec.fields.map((f) => f.field)],
    nameField: DEVELOPER_NAME,
    sortKey: (record) => String(record[DEVELOPER_NAME]),
    toFiles: (conn, records) => Promise.resolve(records.map((r) => toFile(spec, r))),
    filePath: (directory, file, namer) => namer.claim(path.join(directory, spec.folder), file.fullName),
    isFile: (content): content is ComponentFile =>
      Boolean(
        content &&
          typeof content === 'object' &&
          spec.required.every((key) => getPath(content as { [key: string]: unknown }, key))
      ),
    describe: (file) => `${spec.label} ${file.fullName}`,
    planImport: async (conn, files): Promise<ImportPlanner<ComponentFile>> => {
      const existing = new Map<string, string>();
      for (const chunk of chunks(
        files.map((f) => f.fullName),
        IN_CHUNK_SIZE
      )) {
        (
          await queryAll(
            conn,
            `SELECT Id, ${DEVELOPER_NAME} FROM ${spec.object} WHERE ${DEVELOPER_NAME} IN ${inList(chunk)}`
          )
        ).forEach((r) => existing.set(String(r[DEVELOPER_NAME]).toLowerCase(), String(r.Id)));
      }
      return (file) => {
        const key = file.fullName.toLowerCase();
        return { key, record: toRecord(spec, file), existingId: existing.get(key) };
      };
    },
  };
}
