/* eslint-disable no-await-in-loop */
/* eslint-disable @typescript-eslint/restrict-template-expressions */
/* eslint-disable camelcase */
/* eslint-disable @typescript-eslint/no-unsafe-assignment */
/* eslint-disable class-methods-use-this */
/* eslint-disable @typescript-eslint/no-unsafe-call */
/* eslint-disable @typescript-eslint/no-unsafe-return */
/* eslint-disable @typescript-eslint/no-unsafe-member-access */
/* eslint-disable @typescript-eslint/no-unused-vars */
/* eslint-disable  @typescript-eslint/no-unsafe-return */
/* eslint-disable @typescript-eslint/no-unsafe-member-access */
/* eslint-disable @typescript-eslint/no-unsafe-call */
/* eslint-disable  class-methods-use-this */

import * as path from 'path';
import * as fs from 'fs';

import { SfCommand, Flags } from '@salesforce/sf-plugins-core';
import { Connection, Messages } from '@salesforce/core';
import { Record } from 'jsforce';

import {
  FILTER_LINKS_FOLDER,
  importFilterLinks,
  importUserFilters,
  listJsonFiles,
  PreferenceConnection,
  USER_FILTERS_FOLDER,
} from '../../../common/preferences';

Messages.importMessagesDirectory(__dirname);
const messages = Messages.loadMessages('gmpkg', 'gmpkg.usergrid.import');

export type OutputOwnerProperty = {
  attributes: {
    type: string;
  };

  Username: string;
};

export type InputOwnerProperty = {
  Id: string;
  username: string;
};

export type InputFilterProperty = {
  type: string;
  value: unknown;
};

export type InputRelatedComponent = {
  type: string;
  label: string;
  name: string;
  component: string;
  attributes: unknown;
};

export type UserGridAttributes = {
  userGridId: string;
  userGridApiName: string;
  adminFilter: string;
  density: string;
};

export type InputRecord = {
  Id: string;
  fullName: string;
  label: string;
  objectApiName: string;
  description: string;
  createdDate: string;
  createdById: string;
  lastModifiedDate: string;
  lastModifiedById: string;
  owner: InputOwnerProperty;
  formulas: unknown;
  columns: string[];
  cellColoring: unknown;
  columnStyle: unknown;
  groupBy: string[];
  aggregate: unknown;
  filter: InputFilterProperty;
  lockedFilter: unknown;
  searchFields: string[];
  sort: Array<{
    fieldApiName: string;
    order: string;
  }>;
  pageSize: number;
  denstity: string;
  customLabels: unknown;
  customIcon: string;
  frozenColumns: number;
  showColumnBorder: boolean;
  showRecordDetails: boolean;
  enableSplitView: boolean;
  relatedLayout: string;
  related: InputRelatedComponent[];
  actions: unknown;
  pagination: string;
  interactiveFilters: string;
  gridExplorer: string;
  enableExport: string;
  enalbleImport: string;
  enableUserFilter: string;
  enableFilterLink: string;
  enableAutoFill: string;
  hiddenColumns: string[];
  defaultValues: unknown;
  hiddenFields: string[];
  fullRecordCreation: boolean;
  buttonActions: boolean;
  recordActions: unknown;
  massClone: string;
  massUpdate: string;
  massDelete: string;
  modalCreate: string;
  modalUpdate: string;
  inlineCreate: string;
  inlineUpdate: string;
  collapseGroups: boolean;
  multiLevelGrouping: boolean;
  readOnlyFields: string[] | string;
  charts: unknown;
  defaultMode: string;
  inlineDelete: string;
  visibleActions: number;
};

const USER_GRID_OBJECT = 'gmpkg__xUser_Grid__c';

export type OutputRelatedComponent = {
  key: string;
  type: string;
  label: string;
  props: string;
  component: string;
  attributes: {
    userGridId: string;
    adminFilter: string;
    density: string;
  };
};

export default class UserGridImport extends SfCommand<boolean> {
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

    'include-user-filters': Flags.boolean({
      summary: messages.getMessage('flags.includeUserFilters.summary'),
      default: false,
      dependsOn: ['directory'],
    }),

    'include-filter-links': Flags.boolean({
      summary: messages.getMessage('flags.includeFilterLinks.summary'),
      default: false,
      dependsOn: ['directory'],
    }),

    'api-version': Flags.orgApiVersion({
      summary: messages.getMessage('flags.orgApiVersion.summary'),
      required: true,
    }),
  };

  private connection: Connection | undefined;
  private userGridCache: Record[] = [];

  /**
   * Imports the files in order: grids that list related grids go last, so their child grids exist and resolve to an Id.
   * Then, with --include-user-filters and --include-filter-links, the User Filters and Quick Filter Links of the
   * directory, in that order: a link needs its User Filter.
   */
  public async run(): Promise<boolean> {
    const { flags } = await this.parse(UserGridImport);

    if (!flags.file && !flags.directory) {
      this.error('Missing file or directory)');
    }

    // The flag's Connection comes from the copy of @salesforce/core inside sf-plugins-core.
    this.connection = flags['target-org'].getConnection(flags['api-version']) as unknown as Connection;
    await this.buildCache();

    const fileList: string[] = [];

    if (flags.file) {
      fileList.push(flags.file);
    }

    if (flags.directory) {
      const getFiles = (dir: string): void => {
        fs.readdirSync(dir).forEach((file) => {
          const filePath = path.join(String(dir), file);
          const fileStat = fs.statSync(filePath);

          if (fileStat.isDirectory()) {
            // User Filter and Filter Link files are not grids.
            if (file !== USER_FILTERS_FOLDER && file !== FILTER_LINKS_FOLDER) getFiles(filePath);
          } else if (!fileList.includes(filePath) && filePath.endsWith('.json')) {
            fileList.push(filePath);
          }
        });
      };

      getFiles(flags.directory);
    }

    const inputs = fileList
      .map((file) => ({ file, inputRec: JSON.parse(String(fs.readFileSync(file))) as InputRecord }))
      .sort((a, b) => Number(a.inputRec.related?.length > 0) - Number(b.inputRec.related?.length > 0));

    this.progress.start(0, {}, { title: 'Import progress' });
    this.progress.setTotal(inputs.length);

    let index = 0;
    for (const { file, inputRec } of inputs) {
      this.info(` --> Importing ${String(inputRec.fullName)}`);

      const outputRec: Record = {
        Id: this.getUserGridId(inputRec.fullName),
        Name: inputRec.label,
        Owner: this.buildOwner(inputRec, flags.owner),
        gmpkg__Developer_Name__c: inputRec.fullName,
        gmpkg__Object_Name__c: inputRec.objectApiName,
        gmpkg__Comment__c: inputRec.description,
        gmpkg__Formulas__c: this.buildFormulas(inputRec),
        gmpkg__Columns__c: this.buildColumns(inputRec),
        gmpkg__Cell_Coloring__c: this.buildCellColoring(inputRec),
        gmpkg__Column_Style__c: this.buildColumnStyle(inputRec),
        gmpkg__GroupBy__c: this.buildGroupBy(inputRec),
        gmpkg__Aggregate__c: this.buildAggregate(inputRec),
        gmpkg__FilterType__c: this.buildFilterType(inputRec),
        gmpkg__QuickFilters__c: this.buildQuickFilters(inputRec),
        gmpkg__Filter__c: this.buildAdvancedFilter(inputRec),
        gmpkg__Admin_Filter__c: this.buildLockedFilter(inputRec),
        gmpkg__Search_Fields__c: this.buildSearchFields(inputRec),
        gmpkg__Sort__c: this.buildSort(inputRec),
        gmpkg__PageSize__c: inputRec.pageSize,
        gmpkg__Compact_Density__c: this.buildDensity(inputRec),
        gmpkg__Custom_Label__c: this.buildCustomLabels(inputRec),
        gmpkg__Custom_Icon__c: inputRec.customIcon,
        gmpkg__Frozen_Columns__c: inputRec.frozenColumns,
        gmpkg__Show_Column_Border__c: inputRec.showColumnBorder,
        gmpkg__Show_Record_Details__c: inputRec.showRecordDetails,
        gmpkg__Split_View__c: inputRec.enableSplitView,
        gmpkg__Pagination__c: inputRec.pagination,
        gmpkg__InteractiveFilters__c: inputRec.interactiveFilters,
        gmpkg__GridExplorer__c: inputRec.gridExplorer,
        gmpkg__Record_Related_Layout__c: inputRec.relatedLayout,
        gmpkg__Record_Related__c: this.buildRelated(inputRec),
        gmpkg__Actions__c: this.buildActions(inputRec),
        gmpkg__Export__c: inputRec.enableExport,
        gmpkg__Import__c: inputRec.enalbleImport,
        gmpkg__EndUser_Filter__c: inputRec.enableUserFilter,
        gmpkg__Filter_Link__c: inputRec.enableFilterLink,
        gmpkg__AutoFill__c: inputRec.enableAutoFill,
        gmpkg__Hidden_Columns__c: this.buildHiddenColumns(inputRec),
        gmpkg__Default_Values__c: this.buildDefaultValues(inputRec),
        gmpkg__Hidden_Fields__c: this.buildHiddenFields(inputRec),
        gmpkg__FullRecord_Creation__c: inputRec.fullRecordCreation,
        gmpkg__Actions_As_Buttons__c: inputRec.buttonActions,
        gmpkg__Record_Actions__c: this.buildRecordActions(inputRec),
        gmpkg__MassClone__c: inputRec.massClone,
        gmpkg__MassUpdate__c: inputRec.massUpdate,
        gmpkg__MassDelete__c: inputRec.massDelete,
        gmpkg__ModalCreate__c: inputRec.modalCreate,
        gmpkg__ModalUpdate__c: inputRec.modalUpdate,
        gmpkg__InlineCreate__c: inputRec.inlineCreate,
        gmpkg__InlineUpdate__c: inputRec.inlineUpdate,
        gmpkg__Collapse_Groups__c: inputRec.collapseGroups,
        gmpkg__MultiLevel_Grouping__c: inputRec.multiLevelGrouping,
        gmpkg__ReadOnly_Fields__c: this.buildReadOnlyFields(inputRec),
        gmpkg__Charts__c: this.buildCharts(inputRec),
        gmpkg__Default_Mode__c: inputRec.defaultMode,
        gmpkg__InlineDelete__c: inputRec.inlineDelete,
        gmpkg__Visible_Actions__c: inputRec.visibleActions,
      };

      this.progress.update(index++);

      if (!(await this.saveRecord(outputRec))) {
        this.error(`Unable to import ${file}`);
      }
    }

    this.progress.finish();

    const connection = this.connection as unknown as PreferenceConnection;
    if (flags['include-user-filters']) {
      const files = listJsonFiles(path.join(flags.directory, USER_FILTERS_FOLDER));
      if (files.length === 0) this.warn(`No User Filter file in ${path.join(flags.directory, USER_FILTERS_FOLDER)}`);
      else await importUserFilters(connection, files, this, flags.owner);
    }
    if (flags['include-filter-links']) {
      const files = listJsonFiles(path.join(flags.directory, FILTER_LINKS_FOLDER));
      if (files.length === 0) this.warn(`No Filter Link file in ${path.join(flags.directory, FILTER_LINKS_FOLDER)}`);
      else await importFilterLinks(connection, files, this, flags.owner);
    }

    return true;
  }

  /**
   * The owner by Username, from --owner or the file. Without one, the record is owned by the user running the import.
   */
  private buildOwner(inputRec: InputRecord, owner: string): OutputOwnerProperty | undefined {
    const username = owner || inputRec.owner?.username;

    if (!username) return undefined;

    return {
      attributes: {
        type: 'User',
      },
      Username: String(username),
    };
  }

  private buildReadOnlyFields(inputRec: InputRecord): unknown {
    if (Array.isArray(inputRec.readOnlyFields)) {
      return inputRec.readOnlyFields.join(',');
    }

    return inputRec.readOnlyFields;
  }

  private buildCharts(inputRec: InputRecord): unknown {
    if (inputRec.charts) {
      return JSON.stringify(inputRec.charts);
    }
  }

  private buildColumns(inputRec: InputRecord): unknown {
    if (inputRec.columns) {
      return JSON.stringify(inputRec.columns);
    }
  }

  private buildFormulas(inputRec: InputRecord): unknown {
    if (inputRec.formulas) {
      return JSON.stringify(inputRec.formulas);
    }

    return '[]';
  }

  private buildCellColoring(inputRec: InputRecord): unknown {
    if (inputRec.cellColoring) {
      return JSON.stringify(inputRec.cellColoring);
    }

    return '{}';
  }

  private buildColumnStyle(inputRec: InputRecord): unknown {
    if (inputRec.columnStyle) {
      return JSON.stringify(inputRec.columnStyle);
    }

    return '{}';
  }

  private buildGroupBy(inputRec: InputRecord): unknown {
    if (inputRec.groupBy && inputRec.groupBy.length > 0) {
      return inputRec.groupBy.join(',');
    }

    return '';
  }

  private buildAggregate(inputRec: InputRecord): unknown {
    if (inputRec.aggregate) {
      return JSON.stringify(inputRec.aggregate);
    }

    return null;
  }

  private buildActions(inputRec: InputRecord): unknown {
    if (inputRec.actions) {
      return JSON.stringify(inputRec.actions);
    }

    return '[]';
  }

  private buildRecordActions(inputRec: InputRecord): unknown {
    if (inputRec.recordActions) {
      return JSON.stringify(inputRec.recordActions);
    }

    return '[]';
  }

  private buildDensity(inputRec: InputRecord): boolean {
    return inputRec.denstity === 'compact';
  }

  private buildFilterType(inputRec: InputRecord): string {
    return inputRec.filter.type;
  }

  private buildQuickFilters(inputRec: InputRecord): unknown {
    if (inputRec.filter.type === 'Quick' && inputRec.filter.value) {
      return JSON.stringify(inputRec.filter.value);
    }

    return '[]';
  }

  private buildAdvancedFilter(inputRec: InputRecord): unknown {
    if (inputRec.filter.type !== 'Quick' && inputRec.filter.value) {
      return JSON.stringify(inputRec.filter.value);
    }

    return '{"and" : []}';
  }

  private buildLockedFilter(inputRec: InputRecord): unknown {
    if (inputRec.lockedFilter) {
      return JSON.stringify(inputRec.lockedFilter);
    }
  }

  private buildSearchFields(inputRec: InputRecord): unknown {
    if (inputRec.searchFields && inputRec.searchFields.length > 0) {
      return inputRec.searchFields.join(',');
    }

    return '';
  }

  private buildSort(inputRec: InputRecord): unknown {
    if (inputRec.sort && inputRec.sort.length > 0) {
      return inputRec.sort
        .map((s) => `${s.fieldApiName} ${s.order} nulls ${s.order === 'asc' ? 'first' : 'last'}`)
        .join(',');
    }

    return '';
  }

  /**
   * The related list with each child grid's developer name replaced by its Id. UserDataGridComponent also accepts a
   * developer name, so it's kept, with a warning, when the grid isn't in the org yet.
   */
  private buildRelated(inputRec: InputRecord): unknown {
    if (inputRec.related && inputRec.related.length > 0) {
      return JSON.stringify(
        inputRec.related.map((cmp: InputRelatedComponent) => {
          if (cmp.type === 'GM - User Grid') {
            const attributes = cmp.attributes as UserGridAttributes;
            if (attributes?.userGridApiName) {
              attributes.userGridId = this.getUserGridId(attributes.userGridApiName) || attributes.userGridApiName;
              if (attributes.userGridId === attributes.userGridApiName) {
                this.warn(
                  `Related grid ${attributes.userGridApiName} not found; its developer name is used instead of its Id`
                );
              }
              delete attributes.userGridApiName;
            }
          }

          return cmp;
        })
      );
    }

    return '[]';
  }

  private buildCustomLabels(inputRec: InputRecord): unknown {
    if (inputRec.customLabels) {
      return JSON.stringify(inputRec.customLabels);
    }
  }

  private buildHiddenColumns(inputRec: InputRecord): unknown {
    if (inputRec.hiddenColumns && inputRec.hiddenColumns.length > 0) {
      return inputRec.hiddenColumns.join(',');
    }

    return '';
  }

  private buildDefaultValues(inputRec: InputRecord): unknown {
    if (inputRec.defaultValues) {
      return JSON.stringify(inputRec.defaultValues);
    }

    return null;
  }

  private buildHiddenFields(inputRec: InputRecord): unknown {
    if (inputRec.hiddenFields && inputRec.hiddenFields.length > 0) {
      return inputRec.hiddenFields.join(',');
    }

    return '';
  }

  /**
   * Inserts or updates a User Grid. A new grid is added to the cache, so a parent imported later in this run resolves
   * its Id.
   */
  private async saveRecord(outputRec: Record): Promise<boolean> {
    try {
      if (this.connection) {
        if (!outputRec.Id) {
          const result = await this.connection.insert(USER_GRID_OBJECT, outputRec);
          if (!result.success) throw new Error(JSON.stringify(result.errors));
          this.userGridCache.push({ Id: result.id, gmpkg__Developer_Name__c: outputRec.gmpkg__Developer_Name__c });
        } else {
          const result = await this.connection.update(USER_GRID_OBJECT, outputRec as Record & { Id: string });
          if (!result.success) throw new Error(JSON.stringify(result.errors));
        }
      }
      return true;
    } catch (err) {
      this.error(String(err));
    }
  }

  private getUserGridId(userGridApiName: string): string {
    if (this.userGridCache) {
      const userGrid = this.userGridCache.find((x) => x.gmpkg__Developer_Name__c === userGridApiName);

      if (userGrid?.Id) {
        return userGrid.Id;
      }
    }

    return '';
  }

  private async buildCache(): Promise<boolean> {
    if (this.connection) {
      this.userGridCache = (
        await this.connection.query(`SELECT Id, Name, gmpkg__Developer_Name__c FROM ${USER_GRID_OBJECT}`)
      ).records;
    }

    return true;
  }
}
