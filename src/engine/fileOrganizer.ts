/**
 * Where export files go and which files an import reads. Each command writes to its own folder under --directory;
 * record definitions name theirs, the folders below belong to commands outside the engine.
 */
import * as fs from 'fs';
import * as path from 'path';

/** `usergrid export` and `gridbuddy migrate`. */
export const USER_GRIDS_FOLDER = 'usergrids';
/** `gridbuddy export`. */
export const GRIDBUDDY_FOLDER = 'gridbuddy';
/** The reports of `gridbuddy migrate` and `gridbuddy migrate-userfilters`. */
export const REPORTS_FOLDER = 'reports';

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

export function writeJson(file: string, content: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(content, null, 2));
}

/** The parsed content of a JSON file, or `undefined` when it can't be read or parsed. */
export function readJson(file: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as unknown;
  } catch {
    return undefined;
  }
}

/** The .json files under `target` and its sub-directories but `skip`, sorted; `target` itself when it is a file. */
export function listJsonFiles(target: string, skip: readonly string[] = []): string[] {
  if (!fs.existsSync(target)) return [];
  if (!fs.statSync(target).isDirectory()) return [target];

  return fs
    .readdirSync(target)
    .sort()
    .flatMap((entry) => {
      const full = path.join(target, entry);
      if (fs.statSync(full).isDirectory()) return skip.includes(entry) ? [] : listJsonFiles(full, skip);
      return full.endsWith('.json') ? [full] : [];
    });
}

/**
 * The files an import reads: `file`, and with `directory`, `<directory>/<folder>` when it exists (an export directory),
 * else the files of `<directory>` outside `otherFolders` (the folders of the other commands).
 */
export function importFiles(
  folder: string,
  file: string | undefined,
  directory: string | undefined,
  otherFolders: readonly string[]
): string[] {
  const files = file ? [file] : [];
  if (directory) {
    const nested = path.join(directory, folder);
    files.push(...(fs.existsSync(nested) ? listJsonFiles(nested) : listJsonFiles(directory, otherFolders)));
  }
  return [...new Set(files)];
}
