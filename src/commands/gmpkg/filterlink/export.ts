import { SfCommand, Flags } from '@salesforce/sf-plugins-core';
import { Messages } from '@salesforce/core';

import { exportFilterLinks, PreferenceConnection, selectionFromFlags } from '../../../common/preferences';

Messages.importMessagesDirectory(__dirname);
const messages = Messages.loadMessages('gmpkg', 'gmpkg.filterlink.export');

export type FilterLinkExportResult = { files: string[] };

export default class FilterLinkExport extends SfCommand<FilterLinkExportResult> {
  public static readonly summary = messages.getMessage('summary');
  public static readonly description = messages.getMessage('description');
  public static readonly examples = messages.getMessages('examples');

  public static readonly flags = {
    'target-org': Flags.requiredOrg({
      summary: messages.getMessage('flags.targetOrg.summary'),
      required: true,
    }),

    query: Flags.string({
      summary: messages.getMessage('flags.query.summary'),
      char: 'q',
      required: false,
    }),

    object: Flags.string({
      summary: messages.getMessage('flags.object.summary'),
      char: 's',
      required: false,
    }),

    all: Flags.boolean({
      summary: messages.getMessage('flags.all.summary'),
      char: 'a',
      default: false,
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

  public async run(): Promise<FilterLinkExportResult> {
    const { flags } = await this.parse(FilterLinkExport);

    const selection = selectionFromFlags(flags);
    if (typeof selection === 'string') this.error(selection);

    const connection = flags['target-org'].getConnection(flags['api-version']) as unknown as PreferenceConnection;
    const files = await exportFilterLinks(connection, selection, flags.directory, this);

    this.log(`Exported ${files.length} Filter Link(s) to ${flags.directory}`);
    return { files };
  }
}
