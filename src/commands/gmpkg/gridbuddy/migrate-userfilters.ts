import * as fs from 'fs';
import * as path from 'path';

import { SfCommand, Flags } from '@salesforce/sf-plugins-core';
import { Messages } from '@salesforce/core';

import { FileNamer, REPORTS_FOLDER, writeJson } from '../../../engine/fileOrganizer';
import { USER_FILTER } from '../../../definitions/userFilter';
import GridBuddyMigrate, { DescribeSource } from './migrate';

Messages.importMessagesDirectory(__dirname);
const messages = Messages.loadMessages('gmpkg', 'gmpkg.gridbuddy.migrate-userfilters');

export type GridBuddyMigrateUserFiltersResult = Array<{
  source: string;
  userFilters: string[];
  report?: string;
  error?: string;
}>;

export default class GridBuddyMigrateUserFilters extends SfCommand<GridBuddyMigrateUserFiltersResult> {
  public static readonly summary = messages.getMessage('summary');
  public static readonly description = messages.getMessage('description');
  public static readonly examples = messages.getMessages('examples');

  public static readonly flags = {
    'target-org': Flags.requiredOrg({
      summary: messages.getMessage('flags.targetOrg.summary'),
      required: true,
    }),

    file: Flags.string({
      summary: messages.getMessage('flags.file.summary'),
      char: 'f',
      required: true,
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

  /**
   * Converts each GridBuddy export file as `gridbuddy migrate` does, then writes its User Filters, as
   * `userfilter import` reads them, and a report of the filters that were left out.
   */
  public async run(): Promise<GridBuddyMigrateUserFiltersResult> {
    const { flags } = await this.parse(GridBuddyMigrateUserFilters);

    if (!fs.existsSync(flags.file)) this.error(`${flags.file} doesn't exist`);

    const converter = new GridBuddyMigrate([], this.config);
    const connection = flags['target-org'].getConnection(flags['api-version']) as unknown as DescribeSource;
    /** One namer for the run: two GridBuddy grids can give User Filters of the same name on the same grid. */
    const namer = new FileNamer();
    const results: GridBuddyMigrateUserFiltersResult = [];

    for (const { source, input, result, error } of await converter.convertFiles(flags.file, connection, (m) =>
      this.warn(m)
    )) {
      if (!result) {
        results.push({ source, userFilters: [], error });
        continue;
      }

      const userFilters = result.userFilters.map((f) => {
        const file = USER_FILTER.filePath(flags.directory, f, namer);
        writeJson(file, f);
        return file;
      });

      const reportFile = path.join(
        flags.directory,
        REPORTS_FOLDER,
        `${result.grids[0].fullName}.userfilters.report.md`
      );
      fs.mkdirSync(path.dirname(reportFile), { recursive: true });
      fs.writeFileSync(reportFile, converter.renderReport(result, 'userfilter'));

      const leftOut = converter.issuesOf(result, 'userfilter').filter((i) => i.kind === 'skipped').length;
      this.log(
        `${converter.sourceName(input)}: ${
          userFilters.length
        } User Filter(s); ${leftOut} left out. Report: ${reportFile}`
      );
      results.push({ source, userFilters, report: reportFile });
    }

    if (results.length > 0 && results.every((r) => r.error)) this.error('No grid was migrated');
    return results;
  }
}
