/** Export: queries the selected records of a type and writes one file each. */
import * as path from 'path';

import { Logger, RecordDefinition, RecordFile } from '../definitions/registry';
import { FileNamer, writeJson } from './fileOrganizer';
import { selectRecords, Selection } from './recordSelector';
import { OrgConnection } from './soqlQueries';

/** Writes one file per record of `selection` under `<directory>/<folder>`; returns the files. */
export async function exportRecords<F extends RecordFile>(
  conn: OrgConnection,
  definition: RecordDefinition<F>,
  selection: Selection,
  directory: string,
  log: Logger
): Promise<string[]> {
  const records = (await selectRecords(conn, definition, selection)).sort((a, b) =>
    definition.sortKey(a).localeCompare(definition.sortKey(b))
  );

  const namer = new FileNamer();
  const files = (await definition.toFiles(conn, records, log)).map((content) => {
    const file = definition.filePath(directory, content, namer);
    writeJson(file, content);
    return file;
  });

  const found = new Set(records.map((r) => String(r[definition.nameField]).toLowerCase()));
  (selection.names ?? [])
    .filter((n) => !found.has(n.toLowerCase()))
    .forEach((n) => log.warn(`${definition.label} ${n} not found`));

  log.info(`Exported ${files.length} ${definition.label}(s) to ${path.join(directory, definition.folder)}`);
  return files;
}
