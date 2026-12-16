/**
 * What a record definition is, and the list of every GridMate record type the export and import commands support. To
 * support a new type: write its definition next to this file, add it to RECORD_DEFINITIONS, and add its two commands.
 */
import { Record } from 'jsforce';

import { FileNamer, GRIDBUDDY_FOLDER, REPORTS_FOLDER, USER_GRIDS_FOLDER } from '../engine/fileOrganizer';
import { RecordOwner } from '../engine/ownerResolver';
import { OrgConnection } from '../engine/soqlQueries';
import { FILTER_LINK } from './filterLink';
import { USER_CALENDAR } from './userCalendar';
import { USER_FILTER } from './userFilter';
import { USER_KANBAN } from './userKanban';

export type Logger = { info(message: string): void; warn(message: string): void };

/** Every export file has an owner, by username. */
export type RecordFile = { owner?: RecordOwner };

/**
 * How to save one file: the record's fields (without owner), its `key` (two files with the same key are the same
 * record: the second is skipped) and the Id of the record it updates; or why it is skipped.
 */
export type PlannedRecord = { key: string; record: Record; existingId?: string } | { skip: string };

/** Plans the save of one file; `ownerId` is the Id of the user who will own the record. */
export type ImportPlanner<F> = (file: F, ownerId: string) => PlannedRecord;

/** One GridMate record type: what the engine needs to export and import it. */
export type RecordDefinition<F extends RecordFile> = {
  /** The record type, as messages name it ("User Filter"). */
  label: string;
  object: string;
  /** The folder of the files, under the export directory. */
  folder: string;
  /** The fields an export queries. */
  fields: string[];
  /** The field --name matches. */
  nameField: string;
  /** A condition every record of the type meets (its preference type), if any. */
  typeCondition?: string;
  /** The order of exported records. */
  sortKey(record: Record): string;
  /** The files of exported records; a record can be left out, with a warning. */
  toFiles(conn: OrgConnection, records: Record[], log: Logger): Promise<F[]>;
  /** Where a file goes under the export directory. */
  filePath(directory: string, file: F, namer: FileNamer): string;
  /** Whether a JSON file is a file of this type. */
  isFile(content: unknown): content is F;
  /** The record of a file, as messages name it. */
  describe(file: F): string;
  /** Looks up what the import needs in the org (existing records…); returns how to save each file. */
  planImport(conn: OrgConnection, files: F[], log: Logger): Promise<ImportPlanner<F>>;
};

export const RECORD_DEFINITIONS = [USER_FILTER, FILTER_LINK, USER_KANBAN, USER_CALENDAR];

/** Every folder an export directory can hold: an import reading a whole directory skips the others'. */
export function allExportFolders(): string[] {
  return [...RECORD_DEFINITIONS.map((d) => d.folder), USER_GRIDS_FOLDER, GRIDBUDDY_FOLDER, REPORTS_FOLDER];
}
