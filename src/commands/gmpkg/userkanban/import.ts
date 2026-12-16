import { SfCommand, Flags } from '@salesforce/sf-plugins-core';
import { Messages } from '@salesforce/core';

import { filesToImport, ImportSummary, importRecords } from '../../../engine/recordImporter';
import { OrgConnection } from '../../../engine/soqlQueries';
import { USER_KANBAN } from '../../../definitions/userKanban';

Messages.importMessagesDirectory(__dirname);
const messages = Messages.loadMessages('gmpkg', 'gmpkg.userkanban.import');

export default class UserKanbanImport extends SfCommand<ImportSummary> {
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
      required: false,
    }),

    directory: Flags.string({
      summary: messages.getMessage('flags.directory.summary'),
      char: 'd',
      required: false,
    }),

    owner: Flags.string({
      summary: messages.getMessage('flags.owner.summary'),
      char: 'u',
      required: false,
    }),

    'api-version': Flags.orgApiVersion({
      summary: messages.getMessage('flags.orgApiVersion.summary'),
      required: true,
    }),
  };

  public async run(): Promise<ImportSummary> {
    const { flags } = await this.parse(UserKanbanImport);

    if (!flags.file && !flags.directory) this.error('Missing --file or --directory');

    const files = filesToImport(USER_KANBAN, flags.file, flags.directory);
    if (files.length === 0) this.error('No User Kanban Board file found');

    // The flag's Connection comes from the copy of @salesforce/core inside sf-plugins-core.
    const connection = flags['target-org'].getConnection(flags['api-version']) as unknown as OrgConnection;
    return importRecords(connection, USER_KANBAN, files, this, flags.owner);
  }
}
