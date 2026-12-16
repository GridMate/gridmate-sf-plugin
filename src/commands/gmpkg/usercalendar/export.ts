import { SfCommand, Flags } from '@salesforce/sf-plugins-core';
import { Messages } from '@salesforce/core';

import { exportRecords } from '../../../engine/recordExporter';
import { selectionFromFlags } from '../../../engine/recordSelector';
import { OrgConnection } from '../../../engine/soqlQueries';
import { USER_CALENDAR } from '../../../definitions/userCalendar';

Messages.importMessagesDirectory(__dirname);
const messages = Messages.loadMessages('gmpkg', 'gmpkg.usercalendar.export');

export type UserCalendarExportResult = { files: string[] };

export default class UserCalendarExport extends SfCommand<UserCalendarExportResult> {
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

  public async run(): Promise<UserCalendarExportResult> {
    const { flags } = await this.parse(UserCalendarExport);

    // The flag's Connection comes from the copy of @salesforce/core inside sf-plugins-core.
    const connection = flags['target-org'].getConnection(flags['api-version']) as unknown as OrgConnection;
    const files = await exportRecords(connection, USER_CALENDAR, selectionFromFlags(flags), flags.directory, this);
    return { files };
  }
}
