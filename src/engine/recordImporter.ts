/* eslint-disable no-await-in-loop */
/** Import: reads the files of a type, matches them with the org's records, then creates or updates them. */
import { Record } from 'jsforce';

import { allExportFolders, Logger, RecordDefinition, RecordFile } from '../definitions/registry';
import { importFiles, readJson } from './fileOrganizer';
import { OwnerResolver } from './ownerResolver';
import { chunks, OrgConnection } from './soqlQueries';

export type ImportSummary = { created: number; updated: number; failed: number; skipped: number };

const DML_CHUNK_SIZE = 200;

type Pending = { label: string; record: Record };

/** The files an import of `definition` reads from --file and --directory. */
export function filesToImport<F extends RecordFile>(
  definition: RecordDefinition<F>,
  file: string | undefined,
  directory: string | undefined
): string[] {
  return importFiles(definition.folder, file, directory, allExportFolders());
}

/**
 * Imports `files`: a file whose record exists (the definition's matching) updates it, the others create one. The
 * owner is `ownerOverride`, else the file's owner username, else the user running the import. Files that aren't of
 * the type, and a second file of the same record, are skipped.
 */
export async function importRecords<F extends RecordFile>(
  conn: OrgConnection,
  definition: RecordDefinition<F>,
  files: string[],
  log: Logger,
  ownerOverride?: string
): Promise<ImportSummary> {
  const summary: ImportSummary = { created: 0, updated: 0, failed: 0, skipped: 0 };

  const contents: Array<{ path: string; file: F }> = [];
  for (const path of files) {
    const content = readJson(path);
    if (definition.isFile(content)) contents.push({ path, file: content });
    else {
      log.warn(`${path} is not a ${definition.label} file; skipped`);
      summary.skipped++;
    }
  }
  if (contents.length > 0) {
    const owners = new OwnerResolver(conn, ownerOverride);
    await owners.load(contents.map((c) => c.file.owner));
    const plan = await definition.planImport(
      conn,
      contents.map((c) => c.file),
      log
    );

    const keys = new Set<string>();
    const toInsert: Pending[] = [];
    const toUpdate: Pending[] = [];
    for (const { path, file } of contents) {
      const label = definition.describe(file);
      let ownerId: string | undefined;
      try {
        ownerId = owners.idOf(file.owner);
      } catch (e) {
        log.warn(`${label} not saved: ${(e as Error).message}`);
        summary.failed++;
        continue;
      }

      const planned = plan(file, owners.effectiveIdOf(file.owner));
      if ('skip' in planned) {
        log.warn(`${label} skipped: ${planned.skip}`);
        summary.skipped++;
        continue;
      }
      if (keys.has(planned.key)) {
        log.warn(`${path}: ${label} skipped: same ${definition.label} as another file`);
        summary.skipped++;
        continue;
      }
      keys.add(planned.key);

      const record = { ...planned.record, ...(ownerId ? { OwnerId: ownerId } : {}) };
      if (planned.existingId) toUpdate.push({ label, record: { ...record, Id: planned.existingId } });
      else toInsert.push({ label, record });
    }

    await save(conn, definition.object, toInsert, toUpdate, log, summary);
  }

  log.info(
    `${definition.label}s: ${summary.created} created, ${summary.updated} updated, ${summary.failed} failed, ` +
      `${summary.skipped} skipped`
  );
  return summary;
}

/** Inserts and updates in batches, warning about each record that failed, and adds the outcome to `summary`. */
async function save(
  conn: OrgConnection,
  object: string,
  toInsert: Pending[],
  toUpdate: Pending[],
  log: Logger,
  summary: ImportSummary
): Promise<void> {
  const failed = new Set<Pending>();
  const run = async (items: Pending[], insert: boolean): Promise<void> => {
    for (const chunk of chunks(items, DML_CHUNK_SIZE)) {
      const records = chunk.map((c) => c.record);
      const results = insert ? await conn.insert(object, records) : await conn.update(object, records);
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
