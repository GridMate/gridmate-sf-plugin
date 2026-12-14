import { SfCommand, Flags } from '@salesforce/sf-plugins-core';
import { Messages } from '@salesforce/core';

import {
  ImportSummary,
  importFiles,
  importFilterLinks,
  PreferenceConnection,
  FILTER_LINKS_FOLDER,
} from '../../../common/preferences';

Messages.importMessagesDirectory(__dirname);
const messages = Messages.loadMessages('gmpkg', 'gmpkg.filterlink.import');

export default class FilterLinkImport extends SfCommand<ImportSummary> {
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
    const { flags } = await this.parse(FilterLinkImport);

    if (!flags.file && !flags.directory) this.error('Missing --file or --directory');

    const files = importFiles(FILTER_LINKS_FOLDER, flags.file, flags.directory);
    if (files.length === 0) this.error('No Filter Link file found');

    const connection = flags['target-org'].getConnection(flags['api-version']) as unknown as PreferenceConnection;
    return importFilterLinks(connection, files, this, flags.owner);
  }
}
