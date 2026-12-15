/* eslint-disable class-methods-use-this */
/* eslint-disable no-await-in-loop */
/* eslint-disable camelcase */
/* eslint-disable @typescript-eslint/no-explicit-any */
import * as path from 'path';
import * as fs from 'fs';

import { SfCommand, Flags } from '@salesforce/sf-plugins-core';
import { Messages } from '@salesforce/core';
import { DescribeSObjectResult, Field } from 'jsforce';

import { UserFilterFile } from '../../../common/preferences';

Messages.importMessagesDirectory(__dirname);
const messages = Messages.loadMessages('gmpkg', 'gmpkg.gridbuddy.migrate');

// ---------------------------------------------------------------------------
// Types: `sf gmpkg gridbuddy export` output
// ---------------------------------------------------------------------------

export type JsonObject = { [key: string]: any };

/** One `AdminFilters[]` or `SavedFilters[]` entry: flat `FilterField_1a`, `Order_By_Field_1`… keys. */
export type GbFilter = JsonObject & { FilterName?: string };

export type GbSavedFilter = {
  /** Id of the user's GBLite__GridBuddySettings__c record. */
  recordId: string;
  ownerId?: string;
  ownerName?: string;
  filter: GbFilter;
};

/** One exported grid: the input of `sf gmpkg gridbuddy migrate`. */
export type GridBuddyExportFile = {
  Id: string;
  Name: string;
  GBLite__Grid_Name__c: string;
  OwnerId?: string;
  Owner?: { Username?: string; Name?: string };
  /** Set when several definitions share the grid name: `v<Grid_Version>` or the record Name. */
  versionSuffix?: string;
  GBLite__Definition__c: JsonObject;
  /**
   * Users' personal saved filters. Exported for reference only: `migrate` doesn't convert them, because GridMate has
   * no private User Filters and they would be visible to every user.
   */
  userFilters: GbSavedFilter[];
  /** GBLite__GB_Global_Meta__c records referenced by the definition's actions. */
  globalMeta: JsonObject[];
};

// ---------------------------------------------------------------------------
// Types: GridBuddy definition
// ---------------------------------------------------------------------------

/**
 * A GridBuddy field reference.
 *
 * - `Contact:Name`                        parent field
 * - `Task:Subject:WhoId`                  child field, linked by the child's `WhoId`
 * - `Account:Name:unrelated`              field of an "unrelated" object (see `relationships`)
 *
 * Filter, sort and grouping fields carry a type suffix: `Contact:OwnerId:REFERENCE`.
 */
export type FieldRef = {
  raw: string;
  object: string;
  field: string;
  link?: string;
  type?: string;
};

export type LevelKind = 'parent' | 'child' | 'unrelated';

export type Level = {
  /** GridBuddy level number: 1 is the parent, then one per child or unrelated object. */
  index: number;
  /** `Contact`, `Task:WhoId`, `Account:unrelated`. */
  key: string;
  kind: LevelKind;
  object: string;
  /** Child lookup to the parent, or `unrelated`. */
  link?: string;
  columns: FieldRef[];
};

export type FieldProperties = { ro?: boolean; st?: string; hdn?: boolean; cw?: number };
/** `dcf`: shown in the row details, not as a column. */
export type AdminFieldProperties = { lbl?: string; qf?: boolean; dcf?: boolean };
export type CrudSettings = {
  Is_Editable?: boolean;
  Is_Createable?: boolean;
  Flat_View_Type?: string;
  Label?: string;
  Label_Plural?: string;
};
export type UnrelatedRelationship = { parentField?: string; unrelatedField?: string };

export type GbModel = {
  gridName: string;
  parentObject: string;
  def: JsonObject;
  levels: Level[];
  fieldProperties: { [objectField: string]: FieldProperties };
  adminFieldProperties: { [objectField: string]: AdminFieldProperties };
  crudSettings: { [key: string]: CrudSettings };
  relationships: { [object: string]: UnrelatedRelationship };
  colorCoding: JsonObject[];
  charts: JsonObject[];
  adminFilters: GbFilter[];
};

/** One GridBuddy filter condition: `FilterField_<level><slot>`, numbered 1–10 as in `Advanced_Filter_<level>`. */
export type GbCondition = { number: number; slot: string; ref: FieldRef; operator: string; value: unknown };

type GbOperator =
  | 'eq'
  | 'ne'
  | 'contains'
  | 'notContains'
  | 'startsWith'
  | 'endsWith'
  | 'includes'
  | 'excludes'
  | '>'
  | '>='
  | '<'
  | '<=';

export type LogicNode = { leaf: number } | { op: 'and' | 'or'; children: LogicNode[] };

// ---------------------------------------------------------------------------
// Types: GridMate User Grid (`sf gmpkg usergrid import` input)
// ---------------------------------------------------------------------------

export type FilterNode = JsonObject;

export type SortEntry = { fieldApiName: string; order: 'asc' | 'desc' };

export type RelatedEntry =
  | {
      type: 'GM - User Grid';
      key: string;
      label: string;
      component: 'gmpkg:UserDataGridComponent';
      attributes: { userGridApiName: string; adminFilter: string; density: string };
    }
  | {
      type: 'Custom Component';
      key: string;
      name: string;
      label: string;
      component: 'gmpkg:RecordLayoutLWCComponent';
      /** `recordLayout` is the layout JSON as a string; `targetId` picks the row's record. */
      attributes: { recordLayout: string; targetId: string; density: string };
    };

/** `Inherited` takes the org-wide GridMate setting. */
export type Permission = 'Enable' | 'Disable' | 'Inherited';

export type UserGridFile = {
  fullName: string;
  label: string;
  objectApiName: string;
  description: string;
  owner?: { Id?: string; username?: string };
  columns: string[];
  customLabels?: { [column: string]: string };
  columnStyle: { [column: string]: string };
  cellColoring?: JsonObject;
  aggregate?: { [column: string]: string };
  readOnlyFields?: string[];
  /** Field values of a new record: `{"Problem_Set__c": "$recordId"}`. */
  defaultValues?: { [field: string]: string };
  groupBy: string[];
  multiLevelGrouping?: boolean;
  collapseGroups?: boolean;
  sort: SortEntry[];
  filter: { type: 'Advanced'; value: FilterNode };
  searchFields: string[];
  pageSize: number;
  /** Spelled as `usergrid import` expects it. */
  denstity: 'compact' | 'comfy';
  showRecordDetails?: boolean;
  relatedLayout?: string;
  related: RelatedEntry[];
  actions: JsonObject[];
  recordActions: JsonObject[];
  charts?: JsonObject[];
  defaultMode?: 'read' | 'edit';
  inlineUpdate: Permission;
  modalUpdate: Permission;
  inlineCreate: Permission;
  modalCreate: Permission;
  inlineDelete: Permission;
  massDelete: Permission;
  massUpdate: Permission;
  massClone: Permission;
  enableExport: Permission;
  /** Spelled as `usergrid import` expects it. */
  enalbleImport: Permission;
  enableUserFilter: Permission;
  gridExplorer: Permission;
  interactiveFilters?: Permission;
};

// ---------------------------------------------------------------------------
// Types: conversion
// ---------------------------------------------------------------------------

export type IssueKind =
  /** A column or field that doesn't exist in the target org. */
  | 'dropped-field'
  /** A filter, colour rule or chart that failed a check and was left out. */
  | 'skipped'
  /** Something that needs a manual step in GridMate. */
  | 'manual'
  /** Converted, but worth checking. */
  | 'warning';

/**
 * `userfilter` marks an issue about the User Filters, reported by `gridbuddy migrate-userfilters`; the others are
 * about the grids, reported by `gridbuddy migrate`.
 */
export type IssueTopic = 'grid' | 'userfilter';

export type Issue = { kind: IssueKind; grid: string; message: string; topic?: IssueTopic };

export type ConversionResult = {
  /** Parent first, then child grids. */
  grids: UserGridFile[];
  /** The grids' User Filters, as `userfilter import` reads them. Each grid's Default filter comes first. */
  userFilters: UserFilterFile[];
  issues: Issue[];
  source: { gridName: string; recordName: string; recordId: string; versionSuffix?: string };
};

export type ResolvedField = {
  /** The field at the end of the path. */
  field: Field;
  /** The object that owns `field`. */
  objectName: string;
  /** The path with the API names' exact case, e.g. `Account.Owner.Name`. */
  path: string;
  /** True when the path goes through at least one lookup. */
  isPath: boolean;
};

/** Where a GridBuddy field lands in GridMate. */
export type ColumnTarget = { gridKey: string; gridObject: string; column: string };
export type ColumnResolver = (ref: FieldRef) => ColumnTarget | undefined;

export type ConditionTarget = {
  /** Object of the grid the condition lands on. */
  gridObject: string;
  /** Field path relative to `gridObject`: `Name`, or `Account.Name` for an unrelated level. */
  path: string;
};

export type ConvertedColorRule = {
  gridKey: string;
  /** Column name, or `*` for the whole row. */
  columnKey: string;
  rule: { color: string; label: string; exp: JsonObject };
};

export type ConvertedChart = { gridKey: string; chart: JsonObject };

export type ActionConversion = {
  actions: JsonObject[];
  recordActions: JsonObject[];
  /** Standard actions that GridMate covers with its permission picklists. */
  skipped: string[];
  manual: string[];
  notes: string[];
};

/** A User Grid being built: the parent, or one child level. */
type GridPlan = {
  key: string;
  object: string;
  level: Level;
  isParent: boolean;
  /** Child lookup to the parent (child grids only). */
  link?: string;
  /** Shown as a concatenated column in GridBuddy (child records joined in one cell of the parent row). */
  concatenated: boolean;
  file: UserGridFile;
  /** Column → the GridBuddy field it came from. */
  sources: Array<{ ref: FieldRef; column: string }>;
  /** GridBuddy row-details fields (`dcf`), in order: shown in a layout in the row details, not as columns. */
  details: Array<{ ref: FieldRef; column: string }>;
  relationshipName?: string;
  relatedLabel: string;
};

/** Where conditions and columns of one GridBuddy level go. */
type LevelTarget = { level: Level; grid: GridPlan; prefix: string };

type FilterOutcome = { node?: FilterNode; error?: string; notes: string[] };

/** One GridBuddy definition being converted. */
type Conversion = {
  file: GridBuddyExportFile;
  def: JsonObject;
  model: GbModel;
  parent: GridPlan;
  plans: GridPlan[];
  targets: Map<number, LevelTarget>;
  userFilters: UserFilterFile[];
  issues: Issue[];
};

export type DescribeSource = { describe$(objectName: string): Promise<DescribeSObjectResult> };

/** One GridBuddy export file, converted or not. */
export type ConvertedFile = {
  source: string;
  input: GridBuddyExportFile;
  result?: ConversionResult;
  error?: string;
};

export type GridBuddyMigrateResult = Array<{
  source: string;
  grids: string[];
  report?: string;
  error?: string;
}>;

/** A condition, filter, colour rule or chart that can't be converted safely. It is left out and reported. */
export class FilterError extends Error {}

/** Thrown for charts GridMate has no equivalent for (tiles, KPIs): reported as manual, not as a failed check. */
export class ManualChartError extends FilterError {}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** GridMate loads only the first 50 User Filters of a grid, by name. */
export const USER_FILTER_LIST_LIMIT = 50;

const DEFAULT_FILTER_NAME = 'Default filter';
const FILTER_SLOTS = 'abcdefghij';

const ID_PATTERN = /^[a-zA-Z0-9]{15}(?:[a-zA-Z0-9]{3})?$/;

/** Field types whose SOQL values the GridMate server quotes. Everything else is written unquoted. */
const QUOTED_TYPES = new Set([
  'string',
  'picklist',
  'multipicklist',
  'combobox',
  'reference',
  'textarea',
  'phone',
  'id',
  'url',
  'email',
  'encryptedstring',
]);

const NUMBER_TYPES = new Set(['currency', 'double', 'int', 'long', 'percent']);

/** Operators the GridMate SOQL filter engine accepts (§5.1). Case-sensitive. */
const SOQL_OPERATORS = new Set([
  '=',
  '!=',
  '>',
  '<',
  '>=',
  '<=',
  'like',
  'notLike',
  'strictLike',
  'in',
  'not in',
  'includes',
  'excludes',
]);

const MAX_SEMI_JOINS = 2;

/**
 * Value used for "is blank" checks. Quoted types get `""`; unquoted types (dates, numbers, booleans) get the SOQL
 * literal `null`, because the server writes their value as is. Untested in GridMate: always reported as a warning.
 */
const BLANK_QUOTED = '';
const BLANK_UNQUOTED = 'null';

/** Value used for "is blank" colour checks. Untested in the GridMate rule engine: always reported. */
const BLANK_COLOR_VALUE = '';

const GB_OPERATORS: { [label: string]: GbOperator } = {
  equals: 'eq',
  '=': 'eq',
  'not equal to': 'ne',
  '!=': 'ne',
  '<>': 'ne',
  contains: 'contains',
  'does not contain': 'notContains',
  'starts with': 'startsWith',
  'ends with': 'endsWith',
  includes: 'includes',
  excludes: 'excludes',
  'greater than': '>',
  '>': '>',
  'greater or equal': '>=',
  '>=': '>=',
  'less than': '<',
  '<': '<',
  'less or equal': '<=',
  '<=': '<=',
};

const DATE_TOKEN = /^\$(Date\.today|DateTime\.now)\(\)\s*(?:([+-])\s*(\d+))?$/i;
/** Salesforce relative date literals: `THIS_FISCAL_YEAR`, `LAST_N_DAYS:30`, `N_FISCAL_YEARS_AGO:2`… */
const SOQL_DATE_LITERAL = new RegExp(
  '^(?:YESTERDAY|TODAY|TOMORROW|(?:LAST|THIS|NEXT)_(?:WEEK|MONTH|QUARTER|YEAR|FISCAL_QUARTER|FISCAL_YEAR)|' +
    '(?:LAST|NEXT)_90_DAYS|' +
    '(?:(?:LAST|NEXT)_N_(?:DAYS|WEEKS|MONTHS|QUARTERS|YEARS|FISCAL_QUARTERS|FISCAL_YEARS)|' +
    'N_(?:DAYS|WEEKS|MONTHS|QUARTERS|YEARS|FISCAL_QUARTERS|FISCAL_YEARS)_AGO):\\d+)$',
  'i'
);

const PICKLIST_VALUE_OPERATORS = new Set(['=', '!=', 'in', 'not in', 'includes', 'excludes']);
const LIST_OPERATORS = new Set(['in', 'not in', 'includes', 'excludes']);

/** GridBuddy colour numbers are 1-based positions in this palette (§4.3). */
const PALETTE = [
  '#EE7A76',
  '#F4BC82',
  '#E7EF8A',
  '#A1F49F',
  '#95D6D5',
  '#BFB5ED',
  '#94B6E7',
  '#D9E8F8',
  '#A6CFD5',
  '#D8D8D8',
];

const COLOR_OPERATORS: { [gbOperator: string]: string } = {
  eq: '=',
  ne: '!=',
  '>': '>',
  '>=': '>=',
  '<': '<',
  '<=': '<=',
  contains: 'like',
  startsWith: 'startsWith',
  endsWith: 'endsWith',
  includes: 'includes',
  excludes: 'excludes',
};

const CHART_TYPES: { [gbType: string]: string } = {
  donut: 'doughnut',
  doughnut: 'doughnut',
  pie: 'pie',
  bar: 'bar',
  column: 'bar',
  line: 'line',
  radar: 'radar',
  polararea: 'polarArea',
};

const CHART_AGGREGATES: { [gb: string]: string } = {
  sum: 'sum',
  avg: 'avg',
  average: 'avg',
  min: 'min',
  max: 'max',
  count: 'count',
};

const CHART_OP_LABELS: { [op: string]: string } = { sum: 'Sum', avg: 'Average', min: 'Minimum', max: 'Maximum' };

/** Column totals (`fieldProperties.st`). */
const AGGREGATE_FUNCTIONS: { [gb: string]: string } = {
  SUM: 'sum',
  AVG: 'avg',
  AVERAGE: 'avg',
  MIN: 'min',
  MAX: 'max',
};

const ID_IN_TEXT = /\b[a-zA-Z0-9]{15}(?:[a-zA-Z0-9]{3})?\b/g;
const STANDARD_ACTION =
  /^(view|preview|open|edit|new|create|add|delete|remove|mass ?(update|edit|create|delete)|clone|export|save|cancel)\b/i;

const REPORT_SECTIONS: Array<{ kind: IssueKind; title: string; intro: string }> = [
  {
    kind: 'dropped-field',
    title: 'Dropped fields',
    intro: "Fields that don't exist in the target org. They were removed from the columns.",
  },
  {
    kind: 'skipped',
    title: 'Left out',
    intro:
      'Filters, colour rules, sorts and charts that failed a check. Recreate them in GridMate if they are still needed.',
  },
  {
    kind: 'manual',
    title: 'Manual steps',
    intro: 'GridBuddy features with no automatic conversion.',
  },
  {
    kind: 'warning',
    title: 'Check after import',
    intro: 'Converted, but worth checking in the GridMate UI.',
  },
];

export default class GridBuddyMigrate extends SfCommand<GridBuddyMigrateResult> {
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

  private connection: DescribeSource | undefined;
  /** Describe results by lower-case object name; `null` for objects that don't exist. One cache for every file. */
  private readonly describeCache = new Map<string, DescribeSObjectResult | null>();

  /**
   * Writes the User Grid files and a report of each GridBuddy export file. The admin filters are migrated by
   * `gridbuddy migrate-userfilters`.
   */
  public async run(): Promise<GridBuddyMigrateResult> {
    const { flags } = await this.parse(GridBuddyMigrate);

    if (!fs.existsSync(flags.file)) this.error(`${flags.file} doesn't exist`);

    const connection = flags['target-org'].getConnection(flags['api-version']) as unknown as DescribeSource;
    const results: GridBuddyMigrateResult = [];

    for (const { source, input, result, error } of await this.convertFiles(flags.file, connection, (m) =>
      this.warn(m)
    )) {
      if (!result) {
        results.push({ source, grids: [], error });
        continue;
      }

      const written: string[] = [];
      for (const grid of result.grids) {
        const file = path.join(flags.directory, grid.objectApiName, `${grid.fullName}.json`);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, JSON.stringify(grid, null, 2));
        written.push(file);
      }

      const reportFile = path.join(flags.directory, `${result.grids[0].fullName}.report.md`);
      fs.writeFileSync(reportFile, this.renderReport(result, 'grid'));

      const count = (kind: IssueKind): number => this.issuesOf(result, 'grid').filter((i) => i.kind === kind).length;
      this.log(
        `${this.sourceName(input)}: ${result.grids.length} User Grid(s); ` +
          `${count('dropped-field')} dropped field(s), ${count('skipped')} left out, ${count(
            'manual'
          )} manual step(s). ` +
          `Report: ${reportFile}`
      );

      results.push({ source, grids: written, report: reportFile });
    }

    if (results.length > 0 && results.every((r) => r.error)) this.error('No grid was migrated');
    return results;
  }

  /**
   * Converts every GridBuddy export file of `target` (a file, or a directory read recursively), describing objects and
   * fields with `connection`. Files that are not GridBuddy exports are skipped with a warning; a file that can't be
   * converted is returned with its error, also warned about. `gridbuddy migrate-userfilters`
   * converts with this, so it finds the same grids as `gridbuddy migrate`.
   */
  public async convertFiles(
    target: string,
    connection: DescribeSource,
    warn: (message: string) => void
  ): Promise<ConvertedFile[]> {
    this.connection = connection;
    const converted: ConvertedFile[] = [];

    for (const source of this.listJsonFiles(target)) {
      const input = JSON.parse(fs.readFileSync(source, 'utf8')) as GridBuddyExportFile;

      if (!input.GBLite__Definition__c?.Parent_Object_Name) {
        warn(`${source} is not a GridBuddy export file; skipped`);
        continue;
      }

      try {
        converted.push({ source, input, result: await this.convertGridBuddy(input) });
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        warn(`${source}: ${message}`);
        converted.push({ source, input, error: message });
      }
    }

    return converted;
  }

  /** The grid name, and its version when several versions were exported. */
  public sourceName(input: GridBuddyExportFile): string {
    return `${input.GBLite__Grid_Name__c}${input.versionSuffix ? ` ${input.versionSuffix}` : ''}`;
  }

  /** The issues of one topic. */
  public issuesOf(result: ConversionResult, topic: IssueTopic): Issue[] {
    return result.issues.filter((i) => (i.topic ?? 'grid') === topic);
  }

  /**
   * The report of one conversion: the grids and their issues (`gridbuddy migrate`), or the User Filters and theirs
   * (`gridbuddy migrate-userfilters`).
   */
  public renderReport(result: ConversionResult, topic: IssueTopic): string {
    const { source, grids } = result;
    const parent = grids[0];
    const issues = this.issuesOf(result, topic);
    const name = `${source.gridName}${source.versionSuffix ? ` ${source.versionSuffix}` : ''}`;
    const lines: string[] = [];

    lines.push(`# GridBuddy ${topic === 'grid' ? 'migration' : 'User Filter migration'} report: ${name}`);
    lines.push('');
    lines.push(`Source: GridBuddy definition \`${source.recordName}\` (\`${source.recordId}\`).`);
    lines.push('');

    if (topic === 'grid') {
      lines.push('## User Grids');
      lines.push('');
      lines.push('| Developer name | Label | Object | Columns |');
      lines.push('| -------------- | ----- | ------ | ------- |');
      for (const grid of grids) {
        lines.push(
          `| \`${grid.fullName}\` | ${this.escapeCell(grid.label)} | ${grid.objectApiName} | ${grid.columns.length} |`
        );
      }
    } else {
      lines.push('## User Filters');
      lines.push('');
      lines.push('| Grid | Object | User Filter | Description |');
      lines.push('| ---- | ------ | ----------- | ----------- |');
      for (const filter of result.userFilters) {
        lines.push(
          `| \`${String(filter.gridName)}\` | ${filter.objectApiName} | ${this.escapeCell(
            filter.name
          )} | ${this.escapeCell(filter.description ?? '')} |`
        );
      }
      if (result.userFilters.length === 0) lines.push('| | | (none) | |');
    }
    lines.push('');

    for (const section of REPORT_SECTIONS) {
      const sectionIssues = issues.filter((i) => i.kind === section.kind);
      if (sectionIssues.length === 0) continue;

      lines.push(`## ${section.title} (${sectionIssues.length})`);
      lines.push('');
      lines.push(section.intro);
      lines.push('');
      lines.push('| Grid | Item |', '| ---- | ---- |');
      lines.push(...sectionIssues.map((i) => `| ${this.escapeCell(i.grid)} | ${this.escapeCell(i.message)} |`));
      lines.push('');
    }

    lines.push('## Next steps');
    lines.push('');
    if (topic === 'grid') {
      lines.push(
        `1. Import: \`sf gmpkg usergrid import -o <org> --api-version <v> -d <migrated dir>\`. Child grids are imported before \`${parent.fullName}\`.`
      );
      lines.push('2. Migrate the admin filters: `sf gmpkg gridbuddy migrate-userfilters`.');
      lines.push(
        '3. Check columns, labels, colours and child grids in the GridMate UI, and work through the items above.'
      );
      lines.push('4. Add the User Grid to Lightning pages: page placement is manual.');
    } else {
      lines.push(
        '1. Import the grids first (`sf gmpkg usergrid import`), then the User Filters: `sf gmpkg userfilter import -o <org> --api-version <v> -d <migrated dir>`.'
      );
      lines.push(
        '2. Check the User Filters in the GridMate UI, work through the items above, then retire the GridBuddy grid.'
      );
    }
    lines.push('');

    return lines.join('\n');
  }

  private listJsonFiles(target: string): string[] {
    if (!fs.statSync(target).isDirectory()) return [target];

    return fs
      .readdirSync(target)
      .sort()
      .flatMap((entry) => {
        const full = path.join(target, entry);
        if (fs.statSync(full).isDirectory()) return this.listJsonFiles(full);
        return full.endsWith('.json') ? [full] : [];
      });
  }

  // ===========================================================================
  // Conversion of one GridBuddy definition
  // ===========================================================================

  /**
   * Converts one GridBuddy definition into User Grid files and the issues to report. Grids with related entries (child
   * grids, the row-details layout) show them as tabs.
   */
  private async convertGridBuddy(file: GridBuddyExportFile): Promise<ConversionResult> {
    const model = this.parseDefinition(file.GBLite__Grid_Name__c, file.GBLite__Definition__c);

    await this.loadSchema(file, model);

    const parent = this.parentPlan(file, model);
    const ctx: Conversion = {
      file,
      def: model.def,
      model,
      parent,
      plans: [parent],
      targets: new Map([[1, { level: model.levels[0], grid: parent, prefix: '' }]]),
      userFilters: [],
      issues: [],
    };

    this.planChildren(ctx);
    this.buildColumns(ctx);
    this.applySettings(ctx);
    this.applyDefaultFilter(ctx);
    this.applyUserFilters(ctx);
    this.applyColors(ctx);
    this.applyCharts(ctx);
    this.applyActions(ctx);
    this.linkChildren(ctx);
    this.applyRowDetails(ctx);
    ctx.plans.filter((p) => p.file.related.length > 0).forEach((p) => (p.file.relatedLayout = 'Tabs'));
    this.reportManualItems(ctx);

    return {
      grids: ctx.plans.filter((p) => this.isEmitted(p)).map((p) => p.file),
      userFilters: ctx.userFilters,
      issues: ctx.issues,
      source: {
        gridName: model.gridName,
        recordName: file.Name,
        recordId: file.Id,
        versionSuffix: file.versionSuffix,
      },
    };
  }

  private addIssue(ctx: Conversion, kind: IssueKind, grid: string, message: string, topic?: IssueTopic): void {
    if (!ctx.issues.some((i) => i.kind === kind && i.grid === grid && i.message === message)) {
      ctx.issues.push({ kind, grid, message, ...(topic ? { topic } : {}) });
    }
  }

  /**
   * Describes every object and lookup path the conversion will look at: each field's own object and, for a lookup, its
   * target object too (read-only name paths, colour rules).
   */
  private async loadSchema(file: GridBuddyExportFile, model: GbModel): Promise<void> {
    const parent = await this.loadObject(model.parentObject);
    if (!parent) throw new Error(`Object ${model.parentObject} doesn't exist in the target org`);

    await Promise.all(model.levels.map((l) => this.loadObject(l.object)));

    for (const [object, rel] of Object.entries(model.relationships)) {
      if (rel.parentField) await this.loadPath(model.parentObject, rel.parentField);
      if (rel.unrelatedField) await this.loadPath(object, rel.unrelatedField);
    }

    for (const ref of this.allRefs(file, model)) {
      const level = this.levelOf(model, ref);
      if (!level) continue;
      await this.loadPath(level.object, ref.field);
    }
  }

  private allRefs(file: GridBuddyExportFile, model: GbModel): FieldRef[] {
    const refs: FieldRef[] = [];
    const add = (raw: unknown, withType: boolean): void => {
      const ref = this.parseFieldRef(String(raw ?? ''), withType);
      if (ref) refs.push(ref);
    };

    this.sortedFieldKeys(model.def).forEach((k) => add(model.def[k], false));
    for (const filter of model.adminFilters) {
      Object.entries(filter)
        .filter(([k]) => /^(FilterField|Order_By_Field|Group_By_Field)_\d/.test(k))
        .forEach(([, v]) => add(v, true));
    }
    model.colorCoding.forEach((r) => {
      add(r.governingField, false);
      add(r.coloredField, false);
    });
    model.charts.forEach((c) => {
      add(c.x_wedge, false);
      add(c.y_value, false);
    });

    return refs;
  }

  // -- grids ------------------------------------------------------------------

  /**
   * A User Grid file with GridBuddy's page size and every permission off. Density is always comfy: GridBuddy's
   * Compact_View is not carried over.
   */
  private newFile(
    file: GridBuddyExportFile,
    model: GbModel,
    fullName: string,
    label: string,
    objectApiName: string
  ): UserGridFile {
    const def = model.def;
    const owner = file.Owner?.Username ? { Id: file.OwnerId, username: file.Owner.Username } : undefined;
    const nameField = this.nameFieldOf(objectApiName);
    const source = `${file.Name}${def.Grid_Version ? `, version ${String(def.Grid_Version)}` : ''}`;

    return {
      fullName,
      label,
      objectApiName,
      description: `Migrated from GridBuddy "${model.gridName}" (${source})`,
      owner,
      columns: [],
      columnStyle: { gm__header: 'width:120px;' },
      groupBy: [],
      sort: [],
      filter: { type: 'Advanced', value: { and: [] } },
      searchFields: nameField ? [nameField] : [],
      pageSize: Number.parseInt(String(def.Page_Size), 10) || 10,
      denstity: 'comfy',
      related: [],
      actions: [],
      recordActions: [],
      inlineUpdate: 'Disable',
      modalUpdate: 'Disable',
      inlineCreate: 'Disable',
      modalCreate: 'Disable',
      inlineDelete: 'Disable',
      massDelete: 'Disable',
      massUpdate: 'Disable',
      massClone: 'Disable',
      enableExport: 'Disable',
      enalbleImport: 'Disable',
      enableUserFilter: 'Disable',
      gridExplorer: 'Disable',
    };
  }

  private parentPlan(file: GridBuddyExportFile, model: GbModel): GridPlan {
    const parentObject = this.describeOf(model.parentObject)?.name ?? model.parentObject;
    const label = file.versionSuffix ? `${model.gridName} ${file.versionSuffix}` : model.gridName;
    const fullName = this.developerName(model.gridName, file.versionSuffix);

    return {
      key: model.levels[0].key,
      object: parentObject,
      level: model.levels[0],
      isParent: true,
      concatenated: false,
      file: this.newFile(file, model, fullName, label, parentObject),
      sources: [],
      details: [],
      relatedLabel: label,
    };
  }

  /**
   * One child grid per child level; unrelated levels become parent lookup columns (`Account.Name` on the parent grid)
   * or child grids.
   */
  // eslint-disable-next-line complexity
  private planChildren(ctx: Conversion): void {
    const { model, parent } = ctx;
    const parentObject = parent.object;
    const label = parent.file.label;
    const childLevels: Array<{ level: Level; object: string; link: string }> = [];

    for (const level of model.levels.slice(1)) {
      const describe = this.describeOf(level.object);
      if (!describe) {
        this.addIssue(
          ctx,
          'dropped-field',
          label,
          `Object ${level.object} doesn't exist: its columns and conditions are dropped`
        );
        continue;
      }

      if (level.kind === 'unrelated') {
        const rel = model.relationships[level.object] ?? {};
        const lookup = rel.parentField ? this.fieldOf(parentObject, rel.parentField) : undefined;
        const pointsToLevel = (lookup?.referenceTo ?? []).some((t) => t.toLowerCase() === describe.name.toLowerCase());

        if (rel.unrelatedField?.toLowerCase() === 'id' && lookup?.relationshipName && pointsToLevel) {
          ctx.targets.set(level.index, { level, grid: parent, prefix: `${lookup.relationshipName}.` });
          continue;
        }

        const childLookup = rel.unrelatedField ? this.fieldOf(describe.name, rel.unrelatedField) : undefined;
        if (rel.parentField?.toLowerCase() === 'id' && childLookup?.type === 'reference') {
          childLevels.push({ level, object: describe.name, link: childLookup.name });
          continue;
        }

        this.addIssue(
          ctx,
          'manual',
          label,
          `Unrelated object ${level.object} (${String(rel.parentField)} → ${String(
            rel.unrelatedField
          )}) can't be converted: its columns and conditions are dropped`
        );
        continue;
      }

      const link = this.fieldOf(describe.name, String(level.link));
      const pointsToParent = (link?.referenceTo ?? []).some((t) => t.toLowerCase() === parentObject.toLowerCase());
      if (!link || !pointsToParent) {
        this.addIssue(
          ctx,
          'dropped-field',
          label,
          `${level.object}.${String(level.link)} doesn't exist or doesn't point to ${parentObject}: child level ${
            level.key
          } is dropped`
        );
        continue;
      }

      childLevels.push({ level, object: describe.name, link: link.name });
    }

    const objectCounts = new Map<string, number>();
    childLevels.forEach((c) => objectCounts.set(c.object, (objectCounts.get(c.object) ?? 0) + 1));
    const childrenWithColumns = childLevels.filter((c) => c.level.columns.length > 0).length;

    for (const child of childLevels) {
      const crud = model.crudSettings[child.level.key] ?? {};
      const describe = this.describeOf(child.object);
      const relationship = this.describeOf(parentObject)?.childRelationships.find(
        (r) =>
          r.childSObject.toLowerCase() === child.object.toLowerCase() &&
          r.field.toLowerCase() === child.link.toLowerCase()
      );
      const relatedLabel = crud.Label_Plural || crud.Label || describe?.labelPlural || child.object;
      const suffix = (objectCounts.get(child.object) ?? 0) > 1 ? `_${this.sanitize(child.link)}` : '';
      const childLabel = childrenWithColumns > 1 ? `${label} - Related (${relatedLabel})` : `${label} - Related`;
      const fullName = `${parent.file.fullName}_${this.objectToken(child.object)}${suffix}`;

      const plan: GridPlan = {
        key: child.level.key,
        object: child.object,
        level: child.level,
        isParent: false,
        link: child.link,
        concatenated: crud.Flat_View_Type === 'concatenated',
        file: this.newFile(ctx.file, model, fullName, childLabel, child.object),
        sources: [],
        details: [],
        relationshipName: relationship?.relationshipName ?? undefined,
        relatedLabel,
      };

      ctx.plans.push(plan);
      ctx.targets.set(child.level.index, { level: child.level, grid: plan, prefix: '' });
    }
  }

  /** Where a GridBuddy field lands: grid and column name. */
  private resolveRef(ctx: Conversion, ref: FieldRef): ColumnTarget | undefined {
    const level = this.levelOf(ctx.model, ref);
    const target = level ? ctx.targets.get(level.index) : undefined;
    if (!target) return undefined;

    const resolved = this.resolveField(target.grid.object, `${target.prefix}${ref.field}`);
    if (!resolved) return undefined;

    return { gridKey: target.grid.key, gridObject: target.grid.object, column: resolved.path };
  }

  private planOf(ctx: Conversion, gridKey: string): GridPlan {
    return ctx.plans.find((p) => p.key === gridKey) ?? ctx.parent;
  }

  /** Child levels with no converted column produce no User Grid (their conditions can still feed cross filters). */
  private isEmitted(plan: GridPlan): boolean {
    return plan.isParent || plan.file.columns.length > 0;
  }

  // -- columns ----------------------------------------------------------------

  /**
   * Splits GridBuddy's columns between the grids. A level that can't be placed was already reported. An `Id` column is
   * dropped (GridMate opens the record from its name), except `Account:Id:unrelated`, which is the parent lookup itself.
   *
   * Row-details fields (`dcf`) go to the plan's details, not the columns. One on a related record is reported and left
   * out: gmpkg:RecordLayoutLWCComponent shows only the object's own fields, and a dotted path breaks the layout.
   */
  private buildColumns(ctx: Conversion): void {
    const { def, model } = ctx;

    for (const key of this.sortedFieldKeys(def)) {
      const ref = this.parseFieldRef(String(def[key]), false);
      if (!ref) continue;

      const level = this.levelOf(model, ref);
      const target = level ? ctx.targets.get(level.index) : undefined;
      if (!target) continue;

      const grid = target.grid;
      let fieldPath = `${target.prefix}${ref.field}`;

      if (ref.field.toLowerCase() === 'id') {
        if (!target.prefix) continue;
        fieldPath = String(model.relationships[ref.object]?.parentField);
      }

      const resolved = this.resolveField(grid.object, fieldPath);
      if (!resolved) {
        this.addIssue(
          ctx,
          'dropped-field',
          grid.file.label,
          `${grid.object}.${fieldPath} doesn't exist (GridBuddy column ${ref.raw})`
        );
        continue;
      }

      if (model.adminFieldProperties[this.propertyKeyOf(ref)]?.dcf === true) {
        if (resolved.isPath) {
          this.addIssue(
            ctx,
            'skipped',
            grid.file.label,
            `Row-details field ${resolved.path} left out: the row-details layout shows only ${grid.object} fields`
          );
        } else if (!grid.details.some((d) => d.column === resolved.path)) {
          grid.details.push({ ref, column: resolved.path });
        }
        continue;
      }

      if (!grid.file.columns.includes(resolved.path)) {
        grid.file.columns.push(resolved.path);
        grid.sources.push({ ref, column: resolved.path });
      }

      if (resolved.field.type === 'textarea' && resolved.field.length > 255) {
        grid.file.columnStyle[resolved.path] = 'cellcontent:wrap';
      }
    }

    for (const plan of ctx.plans) {
      this.applyColumnProperties(ctx, plan);
    }
  }

  /**
   * Labels, totals and read-only flags of the columns. A read-only lookup is listed under both its Id and its name path,
   * because GridMate checks both (§5.5).
   */
  private applyColumnProperties(ctx: Conversion, plan: GridPlan): void {
    const labels: { [column: string]: string } = {};
    const aggregate: { [column: string]: string } = {};
    const readOnly: string[] = [];

    for (const { ref, column } of plan.sources) {
      const key = this.propertyKeyOf(ref);
      const admin = ctx.model.adminFieldProperties[key] ?? {};
      const props = ctx.model.fieldProperties[key] ?? {};

      if (admin.lbl) labels[column] = admin.lbl;

      if (props.ro === true) {
        readOnly.push(column);
        const field = this.resolveField(plan.object, column)?.field;
        const namePath = field ? this.lookupNamePath(column, field) : undefined;
        if (namePath) readOnly.push(namePath);
      }

      const summary = String(props.st ?? '').toUpperCase();
      if (summary && AGGREGATE_FUNCTIONS[summary]) aggregate[column] = AGGREGATE_FUNCTIONS[summary];
      else if (summary)
        this.addIssue(
          ctx,
          'skipped',
          plan.file.label,
          `Column total "${summary}" on ${column}: GridMate has no equivalent`
        );

      if (props.hdn === true)
        this.addIssue(
          ctx,
          'manual',
          plan.file.label,
          `Column ${column} was hidden in GridBuddy; hide it in GridMate if needed`
        );
    }

    if (Object.keys(labels).length) plan.file.customLabels = labels;
    if (Object.keys(aggregate).length) plan.file.aggregate = aggregate;
    if (readOnly.length) plan.file.readOnlyFields = [...new Set(readOnly)];
  }

  // -- settings (§4.1) --------------------------------------------------------

  /**
   * GridBuddy's grid settings and per-object overrides (§4.1).
   *
   * - Mass Create (a new record per ticked row) is GridMate's inline create, unless the object can't be created.
   * - Mass Clone copies the ticked records, which GridBuddy can't do, so the org-wide setting applies.
   * - The grid opens in read mode unless GridBuddy opened in edit mode and the records are editable.
   */
  private applySettings(ctx: Conversion): void {
    const def = ctx.def;
    const gridEditable = this.toBool(def.Is_Editable);
    const gridCreatable = this.toBool(def.Is_Createable);

    for (const plan of ctx.plans) {
      const crud = ctx.model.crudSettings[plan.key] ?? {};
      const editable = crud.Is_Editable !== undefined ? this.toBool(crud.Is_Editable) : gridEditable;
      const creatable = crud.Is_Createable !== undefined ? this.toBool(crud.Is_Createable) : gridCreatable;
      const massCreates =
        this.toBool(def.Enable_Mass_Creates) && (crud.Is_Createable === undefined || this.toBool(crud.Is_Createable));
      const deletes = this.toBool(def.Enable_Deletes);
      const f = plan.file;

      f.inlineUpdate = this.perm(editable);
      f.modalUpdate = this.perm(editable);
      f.inlineCreate = this.perm(creatable || massCreates);
      f.modalCreate = this.perm(creatable);
      f.inlineDelete = this.perm(deletes);
      f.massDelete = this.perm(this.toBool(def.Enable_Delete_All));
      f.massUpdate = this.perm(this.toBool(def.Enable_Mass_Updates));
      f.massClone = 'Inherited';
      f.enableExport = this.perm(this.toBool(def.Enable_Export));
      f.enalbleImport = 'Disable';
      f.enableUserFilter = this.perm(this.toBool(def.Enable_User_Defined_Filtering));
      f.gridExplorer = this.perm(this.toBool(def.Enable_User_Defined_Cols));
      f.defaultMode = this.toBool(def.Edit_By_Default) && editable ? 'edit' : 'read';

      if (plan.isParent) f.showRecordDetails = this.toBool(def.Show_Record_Details);
    }
  }

  // -- filters (§4.4) ---------------------------------------------------------

  /** Converts one GridBuddy filter into criteria for each grid. */
  // eslint-disable-next-line complexity
  private convertFilter(ctx: Conversion, filter: GbFilter): Map<string, FilterOutcome> {
    const { parent } = ctx;
    const outcomes = new Map(ctx.plans.map((p): [string, FilterOutcome] => [p.key, { notes: [] }]));
    const parentParts: Array<FilterNode | undefined> = [];
    const parentNotes = outcomes.get(parent.key)!.notes; // eslint-disable-line @typescript-eslint/no-non-null-assertion
    let parentError: string | undefined;

    const byChildren = new Set(
      this.splitList(filter.Filter_Parent_By_Children).map((v) => v.split(':').slice(1).join(':').toLowerCase())
    );
    const byUnrelated = new Set(
      this.splitList(filter.Filter_Parent_By_Unrelated).map((v) => v.split(':')[1]?.toLowerCase())
    );

    for (const level of ctx.model.levels) {
      const target = ctx.targets.get(level.index);
      const ownership: unknown = filter[`Filter_By_Ownership_${level.index}`];
      const hasCriteria =
        Object.keys(filter).some((k) => k.startsWith(`FilterField_${level.index}`) && filter[k]) ||
        (ownership && !/^all/i.test(String(ownership)));

      if (!hasCriteria) continue;

      const isCrossFilter = level.kind !== 'parent' && byChildren.has(level.key.toLowerCase());
      const isUnrelatedFilter = level.kind === 'unrelated' && byUnrelated.has(level.object.toLowerCase());

      if (!target) {
        if (isCrossFilter || isUnrelatedFilter) parentError = `conditions on ${level.key}, which is not converted`;
        continue;
      }

      if (level.kind === 'unrelated' && target.grid.isParent && !isUnrelatedFilter) {
        parentNotes.push(`conditions on ${level.object} ignored (GridBuddy didn't filter parent records by them)`);
        continue;
      }

      const outcome = outcomes.get(target.grid.key)!; // eslint-disable-line @typescript-eslint/no-non-null-assertion
      const notes = target.grid.isParent ? parentNotes : outcome.notes;
      let node: FilterNode | undefined;

      try {
        const conditions = this.buildLevelFilter(
          filter,
          level.index,
          (c) =>
            this.convertCondition(
              { gridObject: target.grid.object, path: `${target.prefix}${c.ref.field}` },
              c.operator,
              c.value,
              notes
            ),
          notes
        );
        const owner = this.ownershipCondition(target.grid.object, target.prefix, ownership, notes);
        node = this.junction('and', [conditions, owner]);
      } catch (e) {
        const message = e instanceof FilterError ? e.message : String(e);
        if (target.grid.isParent || isCrossFilter) parentError = parentError ?? message;
        if (!target.grid.isParent) outcome.error = message;
        continue;
      }

      if (target.grid.isParent) {
        parentParts.push(node);
      } else {
        outcome.node = node;

        if (isCrossFilter) {
          const relationship = target.grid.relationshipName;
          if (!relationship) {
            parentError =
              parentError ??
              `no relationship from ${parent.object} to ${target.grid.object}.${String(target.grid.link)}`;
          } else {
            parentParts.push({
              [`with ${relationship}`]: {
                operator: 'with',
                field: target.grid.link,
                childSObject: target.grid.object,
                value: this.asFilterValue(node),
              },
            });
          }
        }
      }
    }

    const parentOutcome = outcomes.get(parent.key)!; // eslint-disable-line @typescript-eslint/no-non-null-assertion
    if (parentError) parentOutcome.error = parentError;
    else parentOutcome.node = this.junction('and', parentParts);

    for (const plan of ctx.plans) {
      const outcome = outcomes.get(plan.key)!; // eslint-disable-line @typescript-eslint/no-non-null-assertion
      if (outcome.error || !outcome.node) continue;
      try {
        this.validateFilter(plan.object, this.asFilterValue(outcome.node));
      } catch (e) {
        outcome.error = e instanceof FilterError ? e.message : String(e);
        outcome.node = undefined;
      }
    }

    return outcomes;
  }

  /**
   * The Default filter's sort and grouping go on the grids (§4.2). A lookup sorts on the related record's name, as
   * GridMate does itself: on the lookup, SOQL sorts by record Id.
   *
   * Its criteria don't go on the grid: GridMate applies the grid's own filter (`Filter__c`) underneath every User Filter,
   * so users could never see records outside it. The criteria become a User Filter instead (applyUserFilters), and
   * the grid's own filter stays empty.
   */
  // eslint-disable-next-line complexity
  private applyDefaultFilter(ctx: Conversion): void {
    const { parent } = ctx;
    const defaultFilter = ctx.model.adminFilters.find((f) => this.isDefaultFilter(f));
    if (!defaultFilter) return;

    for (const plan of ctx.plans) {
      const sort: SortEntry[] = [];

      for (const [index, target] of ctx.targets) {
        if (target.grid !== plan) continue;

        for (const suffix of ['', 'b', 'c', 'd', 'e']) {
          const ref = this.parseFieldRef(String(defaultFilter[`Order_By_Field_${index}${suffix}`] ?? ''), true);
          if (!ref) continue;

          const column = this.resolveRef(ctx, ref);
          if (!column || column.gridKey !== plan.key) {
            this.addIssue(ctx, 'skipped', plan.file.label, `Sort on ${ref.raw}: field not converted`);
            continue;
          }
          const order =
            String(defaultFilter[`Sort_Order_${index}${suffix}`] ?? '').toLowerCase() === 'desc' ? 'desc' : 'asc';
          const field = this.resolveField(plan.object, column.column)?.field;
          const fieldApiName = (field && this.lookupNamePath(column.column, field)) ?? column.column;
          if (!sort.some((s) => s.fieldApiName === fieldApiName)) sort.push({ fieldApiName, order });
        }
      }

      plan.file.sort = sort;
    }

    const groupBy: string[] = [];
    for (const suffix of ['', 'b', 'c']) {
      const ref = this.parseFieldRef(String(defaultFilter[`Group_By_Field_1${suffix}`] ?? ''), true);
      if (!ref) continue;

      const column = this.resolveRef(ctx, ref);
      if (!column || column.gridKey !== parent.key) {
        this.addIssue(ctx, 'skipped', parent.file.label, `Grouping on ${ref.raw}: field not converted`);
        continue;
      }
      if (!parent.file.columns.includes(column.column)) {
        parent.file.columns.push(column.column);
        this.addIssue(ctx, 'warning', parent.file.label, `Grouping field ${column.column} added as a column`);
      }
      groupBy.push(column.column);
    }

    parent.file.groupBy = groupBy;
    if (groupBy.length > 1) parent.file.multiLevelGrouping = true;
    if (groupBy.length > 0) parent.file.collapseGroups = !this.toBool(ctx.def.Show_Groupings_Expanded);
  }

  /**
   * Admin filters, the Default filter first, become User Filters (criteria only).
   * Users' personal saved filters are not migrated: GridMate has no private User Filters, so every user would see and
   * could edit them.
   *
   * One GridBuddy filter can produce a part per grid (parent criteria, child criteria); the parts share one name.
   * Filters with the same name and criteria are kept once; the same name with other criteria gets a counter. A Default
   * filter with only sort and grouping is skipped: the grid shows all records anyway.
   */
  // eslint-disable-next-line complexity
  private applyUserFilters(ctx: Conversion): void {
    type Candidate = { filter: GbFilter; name: string };

    const candidates: Candidate[] = ctx.model.adminFilters
      .map((f) => ({ filter: f, name: String(f.FilterName ?? '').trim() }))
      .filter((c) => c.name)
      .sort((a, b) => Number(this.isDefaultFilter(b.filter)) - Number(this.isDefaultFilter(a.filter)));

    const saved = ctx.file.userFilters ?? [];
    if (saved.length > 0) {
      this.addIssue(
        ctx,
        'skipped',
        ctx.parent.file.label,
        `${saved.length} personal saved filter(s) not migrated: GridMate User Filters are shared, so every user ` +
          'would see them. Recreate the ones still needed as admin filters.',
        'userfilter'
      );
    }

    type Accepted = { baseName: string; name: string; signature: string };
    const accepted: Accepted[] = [];
    type Entry = { name: string; description: string; filter: FilterNode };
    const perGrid = new Map<string, Entry[]>();

    for (const candidate of candidates) {
      const parts = new Map<string, FilterNode>();

      for (const [gridKey, outcome] of this.convertFilter(ctx, candidate.filter)) {
        const plan = this.planOf(ctx, gridKey);
        if (!this.isEmitted(plan)) continue;
        if (!plan.isParent && !outcome.node && !outcome.error) continue;

        if (outcome.error) {
          this.addIssue(
            ctx,
            'skipped',
            plan.file.label,
            `User Filter "${candidate.name}" (admin filter) left out: ${outcome.error}`,
            'userfilter'
          );
          continue;
        }
        outcome.notes.forEach((n) =>
          this.addIssue(
            ctx,
            'warning',
            plan.file.label,
            `User Filter "${candidate.name}" (admin filter): ${n}`,
            'userfilter'
          )
        );
        parts.set(gridKey, this.asFilterValue(outcome.node));
      }

      if (parts.size === 0) continue;
      if (this.isDefaultFilter(candidate.filter) && [...parts.values()].every((n) => this.isEmptyFilter(n))) continue;

      const signature = JSON.stringify([...parts]);
      const sameName = accepted.filter((a) => a.baseName === candidate.name);
      if (sameName.some((a) => a.signature === signature)) continue;

      let name = candidate.name;
      for (let i = 2; accepted.some((a) => a.name === name); i++) name = `${candidate.name} ${i}`;
      accepted.push({ baseName: candidate.name, name, signature });

      for (const [gridKey, filter] of parts) {
        const description = this.isDefaultFilter(candidate.filter)
          ? 'GridBuddy Default filter (the view the grid opened on)'
          : 'GridBuddy admin filter';
        perGrid.set(gridKey, [...(perGrid.get(gridKey) ?? []), { name, description, filter }]);
      }
    }

    for (const [gridKey, entries] of perGrid) {
      const plan = this.planOf(ctx, gridKey);
      if (entries.length === 0) continue;

      for (const entry of entries) {
        const userFilter: UserFilterFile = {
          name: entry.name,
          objectApiName: plan.file.objectApiName,
          gridName: plan.file.fullName,
          description: entry.description,
          value: entry.filter,
        };
        ctx.userFilters.push(userFilter);
      }
      if (plan.file.enableUserFilter !== 'Enable') {
        plan.file.enableUserFilter = 'Enable';
        this.addIssue(
          ctx,
          'warning',
          plan.file.label,
          'End-user filtering enabled: GridMate shows User Filters only when it is on'
        );
      }
      if (entries.length > USER_FILTER_LIST_LIMIT) {
        this.addIssue(
          ctx,
          'warning',
          plan.file.label,
          `${entries.length} User Filters: only the first ${USER_FILTER_LIST_LIMIT}, by name, appear in the list; users can search for the others`,
          'userfilter'
        );
      }
    }
  }

  // -- colours, charts, actions -----------------------------------------------

  /**
   * Colour rules onto the grids. Notes are grouped per grid and note, so 30 blank-check rules give one report line.
   */
  private applyColors(ctx: Conversion): void {
    const grouped = new Map<string, { grid: string; note: string; rules: string[] }>();

    for (const rule of ctx.model.colorCoding) {
      const notes: string[] = [];
      const name = `"${String(rule.name ?? '')}"`;

      try {
        const converted = this.convertColorRule(
          rule,
          (ref) => this.resolveRef(ctx, ref),
          (k) => this.planOf(ctx, k).file.columns,
          notes
        );
        const file = this.planOf(ctx, converted.gridKey).file;
        file.cellColoring = file.cellColoring ?? {};
        const rules = (file.cellColoring[converted.columnKey] as JsonObject[] | undefined) ?? [];
        rules.push(converted.rule);
        file.cellColoring[converted.columnKey] = rules;

        for (const note of notes) {
          const key = `${file.label}|${note}`;
          const entry = grouped.get(key) ?? { grid: file.label, note, rules: [] };
          entry.rules.push(name);
          grouped.set(key, entry);
        }
      } catch (e) {
        this.addIssue(
          ctx,
          'skipped',
          ctx.parent.file.label,
          `Colour rule ${name} left out: ${e instanceof Error ? e.message : String(e)}`
        );
      }
    }

    for (const { grid, note, rules } of grouped.values()) {
      this.addIssue(ctx, 'warning', grid, `Colour rule${rules.length > 1 ? 's' : ''} ${rules.join(', ')}: ${note}`);
    }
  }

  private applyCharts(ctx: Conversion): void {
    ctx.model.charts.forEach((chart, index) => {
      const notes: string[] = [];
      const label = `Chart "${String(chart.title ?? '')}"`;

      try {
        const converted = this.convertChart(chart, (ref) => this.resolveRef(ctx, ref), index, notes);
        const file = this.planOf(ctx, converted.gridKey).file;
        file.charts = [...(file.charts ?? []), converted.chart];
        notes.forEach((n) => this.addIssue(ctx, 'warning', file.label, `${label}: ${n}`));
      } catch (e) {
        const kind = e instanceof ManualChartError ? 'manual' : 'skipped';
        const extra = e instanceof ManualChartError ? ' (KPIs: use the "GM - Grid Dashboard" component)' : '';
        this.addIssue(
          ctx,
          kind,
          ctx.parent.file.label,
          `${label}: ${e instanceof Error ? e.message : String(e)}${extra}`
        );
      }
    });
  }

  private applyActions(ctx: Conversion): void {
    const result = this.convertActions(ctx.def.actions, ctx.file.globalMeta ?? []);
    const label = ctx.parent.file.label;

    ctx.parent.file.actions = result.actions;
    ctx.parent.file.recordActions = result.recordActions;
    result.manual.forEach((m) => this.addIssue(ctx, 'manual', label, m));
    result.notes.forEach((n) => this.addIssue(ctx, 'warning', label, n));
  }

  // -- related grids (§5.9) ---------------------------------------------------

  /**
   * One tab per child grid on the parent, filtered on `<lookup> = $recordId` (§5.9). A child grid where records can be
   * created gets the same lookup as a default value: without it, a new record's lookup stays empty and the record drops
   * out of the tab. `$recordId` is resolved per tab, like the tab's filter.
   */
  private linkChildren(ctx: Conversion): void {
    for (const plan of ctx.plans) {
      if (plan.isParent || !this.isEmitted(plan)) continue;

      const entry: RelatedEntry = {
        type: 'GM - User Grid',
        key: plan.relationshipName ?? plan.file.fullName,
        label: plan.relatedLabel,
        component: 'gmpkg:UserDataGridComponent',
        attributes: {
          userGridApiName: plan.file.fullName,
          adminFilter: JSON.stringify({ [String(plan.link)]: { operator: '=', value: '$recordId' } }),
          density: 'comfy',
        },
      };

      ctx.parent.file.related.push(entry);

      const f = plan.file;
      if (f.inlineCreate === 'Enable' || f.modalCreate === 'Enable') {
        f.defaultValues = { ...f.defaultValues, [String(plan.link)]: '$recordId' };
      }
    }
  }

  /**
   * GridBuddy's row-details fields go in a layout shown in each row's details, first in the related list, rendered by
   * gmpkg:RecordLayoutLWCComponent from inline JSON (no Record_Layout__mdt, which DML can't create). Show Record
   * Details is turned off on that grid: it would add the page layout in front, so users would see the fields twice.
   *
   * The component doesn't read the grid's read-only list, so a field read-only in GridBuddy gets its own rule,
   * `Id != null`, which is always true.
   */
  private applyRowDetails(ctx: Conversion): void {
    const alwaysReadOnly: FilterNode = { Id: { operator: '!=', value: null } };

    for (const plan of ctx.plans) {
      if (plan.details.length === 0 || !this.isEmitted(plan)) continue;

      const items = plan.details.map(({ ref, column }) => {
        const key = this.propertyKeyOf(ref);
        const label = ctx.model.adminFieldProperties[key]?.lbl;
        const readOnly = ctx.model.fieldProperties[key]?.ro === true;
        return { apiName: column, ...(label ? { label } : {}), ...(readOnly ? { readOnly: alwaysReadOnly } : {}) };
      });
      const rows: JsonObject[][] = [];
      for (let i = 0; i < items.length; i += 2) rows.push(items.slice(i, i + 2));

      const layout = { sections: [{ name: 'details', label: 'Details', active: true, cols: 2, rows }] };
      plan.file.related.unshift({
        type: 'Custom Component',
        key: 'gbRowDetails',
        name: 'GridBuddy_Row_Details',
        label: 'Details',
        component: 'gmpkg:RecordLayoutLWCComponent',
        attributes: { recordLayout: JSON.stringify(layout), targetId: '$recordId', density: 'comfy' },
      });
      plan.file.showRecordDetails = false;

      this.addIssue(
        ctx,
        'warning',
        plan.file.label,
        `Row details: ${plan.details.map((d) => d.column).join(', ')} shown in a "Details" layout, not as columns; ` +
          "Show Record Details turned off so they don't show twice"
      );
    }
  }

  /**
   * Report lines for GridBuddy features with no full equivalent. Quick filters (toolbar filters on chosen columns) turn
   * on Interactive Filters, an on/off switch per grid with no field list.
   */
  private reportManualItems(ctx: Conversion): void {
    for (const plan of ctx.plans) {
      if (!this.isEmitted(plan)) continue;
      const quickFilters = plan.sources
        .filter(({ ref }) => ctx.model.adminFieldProperties[this.propertyKeyOf(ref)]?.qf === true)
        .map(({ column }) => column);
      if (quickFilters.length === 0) continue;

      plan.file.interactiveFilters = 'Enable';
      this.addIssue(
        ctx,
        'warning',
        plan.file.label,
        `GridBuddy quick filters on ${quickFilters.join(
          ', '
        )}: Interactive Filters turned on (GridMate has no field list)`
      );
    }

    for (const plan of ctx.plans) {
      if (plan.concatenated && plan.file.columns.length > 0) {
        this.addIssue(
          ctx,
          'warning',
          plan.file.label,
          'Shown as a concatenated column of the parent row in GridBuddy: migrated as a child grid'
        );
      }
    }
  }

  // ===========================================================================
  // GridBuddy definition parsing
  // ===========================================================================

  /** Parses a JSON-string property of a definition; GridBuddy stores most nested settings as strings. */
  private parseJsonProp<T>(value: unknown, fallback: T): T {
    if (value === undefined || value === null || value === '') return fallback;
    if (typeof value !== 'string') return value as T;

    try {
      return (JSON.parse(value) as T) ?? fallback;
    } catch {
      return fallback;
    }
  }

  private parseFieldRef(raw: string, withType: boolean): FieldRef | undefined {
    if (!raw || typeof raw !== 'string') return undefined;

    const segments = raw.split(':').map((s) => s.trim());
    const type = withType && segments.length >= 3 ? segments.pop() : undefined;
    if (segments.length < 2 || !segments[0] || !segments[1]) return undefined;

    return { raw, object: segments[0], field: segments[1], link: segments[2] || undefined, type };
  }

  private levelKeyOf(ref: FieldRef): string {
    return ref.link ? `${ref.object}:${ref.link}` : ref.object;
  }

  /** `Contact:OwnerId` style key used by `fieldProperties` and `adminFieldProperties`. */
  private propertyKeyOf(ref: FieldRef): string {
    return `${ref.object}:${ref.field}`;
  }

  private sortedFieldKeys(def: JsonObject): string[] {
    return Object.keys(def)
      .filter((k) => /^Field_\d+$/.test(k) && def[k])
      .sort((a, b) => Number(a.slice(6)) - Number(b.slice(6)));
  }

  /** Level numbers that filters and sorts mention, keyed by level number. */
  private observedLevels(filters: GbFilter[]): Map<number, string> {
    const observed = new Map<number, string>();

    for (const filter of filters) {
      for (const [key, value] of Object.entries(filter)) {
        const match = /^(?:FilterField_|Order_By_Field_)(\d)[a-j]?$/.exec(key);
        if (!match || !value) continue;

        const ref = this.parseFieldRef(String(value), true);
        const level = Number(match[1]);
        if (ref && !observed.has(level)) observed.set(level, this.levelKeyOf(ref));
      }
    }

    return observed;
  }

  /**
   * Parses a GridBuddy definition. Columns are grouped by level key in order of first appearance. Levels are numbered
   * from what the filters say first, then the remaining keys in column order.
   */
  private parseDefinition(gridName: string, def: JsonObject): GbModel {
    const parentObject = String(def.Parent_Object_Name);
    const adminFilters = this.parseJsonProp<GbFilter[]>(def.AdminFilters, []);

    const columnsByKey = new Map<string, FieldRef[]>([[parentObject, []]]);
    for (const key of this.sortedFieldKeys(def)) {
      const ref = this.parseFieldRef(String(def[key]), false);
      if (!ref) continue;

      const levelKey = this.levelKeyOf(ref);
      if (!columnsByKey.has(levelKey)) columnsByKey.set(levelKey, []);
      columnsByKey.get(levelKey)?.push(ref);
    }

    const byIndex = new Map<number, string>([[1, parentObject]]);
    for (const [index, key] of this.observedLevels(adminFilters)) {
      if (index > 1 && ![...byIndex.values()].includes(key)) byIndex.set(index, key);
    }

    let next = 2;
    for (const key of columnsByKey.keys()) {
      if ([...byIndex.values()].includes(key)) continue;
      while (byIndex.has(next)) next++;
      byIndex.set(next, key);
    }

    const levels: Level[] = [...byIndex.entries()]
      .sort(([a], [b]) => a - b)
      .map(([index, key]) => {
        const [object, link] = key.split(':');
        const kind: LevelKind = index === 1 ? 'parent' : link === 'unrelated' ? 'unrelated' : 'child';
        return { index, key, kind, object, link, columns: columnsByKey.get(key) ?? [] };
      });

    return {
      gridName,
      parentObject,
      def,
      levels,
      fieldProperties: this.parseJsonProp(def.fieldProperties, {}),
      adminFieldProperties: this.parseJsonProp(def.adminFieldProperties, {}),
      crudSettings: this.parseJsonProp(def.crudSettings, {}),
      relationships: this.parseJsonProp(def.relationships, {}),
      colorCoding: this.parseJsonProp<JsonObject[]>(def.colorCoding, []),
      charts: this.parseJsonProp<JsonObject[]>(def.charts, []),
      adminFilters,
    };
  }

  private levelOf(model: GbModel, ref: FieldRef): Level | undefined {
    const key = this.levelKeyOf(ref);
    return model.levels.find((l) => l.key === key);
  }

  // ===========================================================================
  // Describe (case-insensitive field and relationship lookups)
  //
  // Load what you need with the async `load*` methods first, then use the synchronous getters.
  // ===========================================================================

  private async loadObject(objectName: string): Promise<DescribeSObjectResult | undefined> {
    const key = objectName.toLowerCase();

    if (!this.describeCache.has(key)) {
      try {
        this.describeCache.set(key, (await this.connection?.describe$(objectName)) ?? null);
      } catch {
        this.describeCache.set(key, null);
      }
    }

    return this.describeCache.get(key) ?? undefined;
  }

  /** Loads every object a dotted path goes through, plus the target of a final lookup field. */
  private async loadPath(objectName: string, fieldPath: string): Promise<void> {
    let current = await this.loadObject(objectName);
    const segments = fieldPath.split('.');

    for (let i = 0; i < segments.length && current; i++) {
      const isLast = i === segments.length - 1;
      const field = isLast ? this.fieldOf(current.name, segments[i]) : this.relationshipOf(current.name, segments[i]);

      if (!field?.referenceTo?.length) return;

      const targets = await Promise.all(field.referenceTo.map((target) => this.loadObject(target)));
      current = targets.find(
        (t) => t && (isLast || this.fieldOf(t.name, segments[i + 1]) || this.relationshipOf(t.name, segments[i + 1]))
      );
    }
  }

  private describeOf(objectName: string): DescribeSObjectResult | undefined {
    return this.describeCache.get(objectName.toLowerCase()) ?? undefined;
  }

  private fieldOf(objectName: string, fieldName: string): Field | undefined {
    const lower = fieldName.toLowerCase();
    return this.describeOf(objectName)?.fields.find((f) => f.name.toLowerCase() === lower);
  }

  /** The lookup field whose relationship name is `relationshipName` (e.g. `Account` → `AccountId`). */
  private relationshipOf(objectName: string, relationshipName: string): Field | undefined {
    const lower = relationshipName.toLowerCase();
    return this.describeOf(objectName)?.fields.find(
      (f) => f.type === 'reference' && f.relationshipName && f.relationshipName.toLowerCase() === lower
    );
  }

  /** Resolves `Field` or `Rel.Rel.Field` from `objectName`. */
  private resolveField(objectName: string, fieldPath: string): ResolvedField | undefined {
    const segments = fieldPath.split('.');
    let currentObjects = [objectName];
    const exactSegments: string[] = [];

    for (let i = 0; i < segments.length - 1; i++) {
      const owner = currentObjects.find((o) => this.relationshipOf(o, segments[i]));
      const lookup = owner ? this.relationshipOf(owner, segments[i]) : undefined;
      if (!lookup?.relationshipName) return undefined;

      exactSegments.push(lookup.relationshipName);
      currentObjects = lookup.referenceTo ?? [];
    }

    const last = segments[segments.length - 1];
    const finalObject = currentObjects.find((o) => this.fieldOf(o, last));
    const field = finalObject ? this.fieldOf(finalObject, last) : undefined;
    if (!field || !finalObject) return undefined;

    exactSegments.push(field.name);
    return {
      field,
      objectName: this.describeOf(finalObject)?.name ?? finalObject,
      path: exactSegments.join('.'),
      isPath: segments.length > 1,
    };
  }

  /**
   * The path to a lookup's display name, e.g. `AccountId` → `Account.Name`, `Account.OwnerId` → `Account.Owner.Name`.
   * Polymorphic lookups use `Name`.
   */
  private lookupNamePath(columnPath: string, field: Field): string | undefined {
    if (field.type !== 'reference' || !field.relationshipName) return undefined;

    const targets = field.referenceTo ?? [];
    const nameField = targets.length === 1 ? this.nameFieldOf(targets[0]) ?? 'Name' : 'Name';
    const prefix = columnPath.includes('.') ? columnPath.slice(0, columnPath.lastIndexOf('.') + 1) : '';

    return `${prefix}${field.relationshipName}.${nameField}`;
  }

  /** Name of the record-name field of an object (`Name`, `Subject`, `CaseNumber`…). */
  private nameFieldOf(objectName: string): string | undefined {
    return this.describeOf(objectName)?.fields.find((f) => f.nameField)?.name;
  }

  /** True when `value` is an active value of the picklist (case-insensitive, as in SOQL). */
  private isActivePicklistValue(field: Field, value: string): boolean {
    const lower = value.toLowerCase();
    return (field.picklistValues ?? []).some(
      (p: { value: string; active: boolean }) => p.active && String(p.value).toLowerCase() === lower
    );
  }

  private looksLikeId(value: string): boolean {
    return ID_PATTERN.test(value) && /\d/.test(value);
  }

  // ===========================================================================
  // Filters
  // ===========================================================================

  private toGbOperator(label: unknown): GbOperator | undefined {
    return GB_OPERATORS[
      String(label ?? '')
        .trim()
        .toLowerCase()
    ];
  }

  private isJunction(node: FilterNode): boolean {
    const keys = Object.keys(node);
    return keys.length === 1 && (keys[0] === 'and' || keys[0] === 'or') && Array.isArray(node[keys[0]]);
  }

  /** `{"and":[…]}` with one key per element, flattening nested junctions of the same kind. */
  private junction(op: 'and' | 'or', nodes: Array<FilterNode | undefined>): FilterNode | undefined {
    const items: FilterNode[] = [];

    for (const node of nodes) {
      if (!node) continue;
      if (this.isJunction(node) && node[op]) items.push(...(node[op] as FilterNode[]));
      else if (this.isJunction(node) && ((node.and ?? node.or) as FilterNode[]).length === 0) continue;
      else items.push(node);
    }

    if (items.length === 0) return undefined;
    if (items.length === 1) return items[0];
    return { [op]: items };
  }

  /** Top-level filter JSON must be a junction. */
  private isDefaultFilter(filter: GbFilter): boolean {
    return (
      String(filter.FilterName ?? '')
        .trim()
        .toLowerCase() === DEFAULT_FILTER_NAME.toLowerCase()
    );
  }

  private isEmptyFilter(node: FilterNode): boolean {
    return this.isJunction(node) && Object.values(node).every((v) => Array.isArray(v) && v.length === 0);
  }

  private asFilterValue(node: FilterNode | undefined): FilterNode {
    if (!node) return { and: [] };
    return this.isJunction(node) ? node : { and: [node] };
  }

  /** Advanced filter logic: `(1 AND 2) OR 3`. */
  private parseLogic(expression: string): LogicNode {
    const tokens = expression.match(/\d+|\(|\)|[A-Za-z]+|\S/g) ?? [];
    let pos = 0;

    const peek = (): string | undefined => tokens[pos]?.toUpperCase();

    const parseOr = (): LogicNode => {
      const children = [parseAnd()];
      while (peek() === 'OR') {
        pos++;
        children.push(parseAnd());
      }
      return children.length === 1 ? children[0] : { op: 'or', children };
    };

    const parseAnd = (): LogicNode => {
      const children = [parseFactor()];
      while (peek() === 'AND') {
        pos++;
        children.push(parseFactor());
      }
      return children.length === 1 ? children[0] : { op: 'and', children };
    };

    const parseFactor = (): LogicNode => {
      const token = peek();
      pos++;

      if (token === '(') {
        const node = parseOr();
        if (peek() !== ')') throw new FilterError(`Unbalanced parentheses in filter logic "${expression}"`);
        pos++;
        return node;
      }
      if (token === 'NOT') throw new FilterError(`NOT is not supported in filter logic "${expression}"`);
      if (token && /^\d+$/.test(token)) return { leaf: Number(token) };

      throw new FilterError(`Invalid filter logic "${expression}"`);
    };

    const tree = parseOr();
    if (pos !== tokens.length) throw new FilterError(`Invalid filter logic "${expression}"`);
    return tree;
  }

  private logicLeaves(node: LogicNode, into = new Set<number>()): Set<number> {
    if ('leaf' in node) into.add(node.leaf);
    else node.children.forEach((c) => this.logicLeaves(c, into));
    return into;
  }

  /** The conditions of one level: `FilterField_<level><a–j>`, numbered 1–10 as in `Advanced_Filter_<level>`. */
  private levelConditions(filter: GbFilter, level: number): GbCondition[] {
    const conditions: GbCondition[] = [];

    [...FILTER_SLOTS].forEach((slot, i) => {
      const ref = this.parseFieldRef(String(filter[`FilterField_${level}${slot}`] ?? ''), true);
      const operator = filter[`FilterOperator_${level}${slot}`] as string;
      if (ref && operator) {
        conditions.push({ number: i + 1, slot, ref, operator, value: filter[`FilterValue_${level}${slot}`] });
      }
    });

    return conditions;
  }

  /** Converts the conditions of one level, combined with `Advanced_Filter_<level>`. */
  private buildLevelFilter(
    filter: GbFilter,
    level: number,
    convert: (condition: GbCondition) => FilterNode | undefined,
    notes: string[]
  ): FilterNode | undefined {
    const conditions = this.levelConditions(filter, level);
    if (conditions.length === 0) return undefined;

    const logic = String(filter[`Advanced_Filter_${level}`] ?? '').trim();
    let tree: LogicNode = logic
      ? this.parseLogic(logic)
      : { op: 'and', children: conditions.map((c) => ({ leaf: c.number })) };

    const referenced = this.logicLeaves(tree);
    const unreferenced = conditions.filter((c) => !referenced.has(c.number));
    if (unreferenced.length > 0) {
      notes.push(
        `conditions ${unreferenced.map((c) => c.number).join(', ')} are not in the filter logic; added with AND`
      );
      tree = { op: 'and', children: [tree, ...unreferenced.map((c) => ({ leaf: c.number }))] };
    }

    const converted = new Map(conditions.map((c) => [c.number, convert(c)]));

    const render = (node: LogicNode): FilterNode | undefined => {
      if ('leaf' in node) return converted.get(node.leaf);
      return this.junction(node.op, node.children.map(render));
    };

    return render(tree);
  }

  /** `('A','B')` with quotes escaped; the server doesn't escape inside the list. */
  private inList(values: string[]): string {
    return `(${values.map((v) => `'${v.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`).join(',')})`;
  }

  private parseInList(value: string): string[] {
    const values: string[] = [];
    const re = /'((?:[^'\\]|\\.)*)'/g;
    let match: RegExpExecArray | null;
    while ((match = re.exec(value)) !== null) values.push(match[1].replace(/\\(.)/g, '$1'));
    return values;
  }

  /**
   * `$Date.today()-30` → a SOQL date literal for the given comparison.
   *
   * - no offset          → `TODAY`
   * - `-N`               → `N_DAYS_AGO:N` (a single day, so every operator keeps its meaning)
   * - `+N`               → `NEXT_N_DAYS` ranges: `> NEXT_N_DAYS:N`, `<= NEXT_N_DAYS:N`, `>= +N` = `> NEXT_N_DAYS:N-1`…
   */
  private dateTokenToSoql(operator: string, token: string): { operator: string; value: string } {
    const match = DATE_TOKEN.exec(token.trim());
    if (!match) throw new FilterError(`Unsupported date token "${token}"`);

    const days = match[3] ? Number(match[3]) : 0;
    if (days === 0) return { operator, value: 'TODAY' };
    if (match[2] === '-') return { operator, value: days === 1 ? 'YESTERDAY' : `N_DAYS_AGO:${days}` };

    const next = (n: number): string => (n === 0 ? 'TODAY' : n === 1 ? 'TOMORROW' : `NEXT_N_DAYS:${n}`);
    switch (operator) {
      case '>':
        return { operator: '>', value: next(days) };
      case '<=':
        return { operator: '<=', value: next(days) };
      case '>=':
        return { operator: '>', value: next(days - 1) };
      case '<':
        return { operator: '<=', value: next(days - 1) };
      case '=':
        if (days === 1) return { operator: '=', value: 'TOMORROW' };
        break;
      case '!=':
        if (days === 1) return { operator: '!=', value: 'TOMORROW' };
        break;
      default:
    }

    throw new FilterError(`"${operator} ${token}" has no SOQL date literal`);
  }

  private normalizeValue(field: Field, value: string): string {
    const type = field.type;

    if (type === 'boolean') {
      const lower = value.toLowerCase();
      if (lower !== 'true' && lower !== 'false') throw new FilterError(`"${value}" is not a boolean for ${field.name}`);
      return lower;
    }

    if (NUMBER_TYPES.has(type)) {
      if (value === '' || !Number.isFinite(Number(value)))
        throw new FilterError(`"${value}" is not a number for ${field.name}`);
      return value;
    }

    if (type === 'date' || type === 'datetime') {
      if (SOQL_DATE_LITERAL.test(value)) return value.toUpperCase();
      let date = value;
      const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
      if (us) date = `${us[3]}-${us[1].padStart(2, '0')}-${us[2].padStart(2, '0')}`;

      if (/^\d{4}-\d{2}-\d{2}$/.test(date)) return type === 'date' ? date : `${date}T00:00:00.000Z`;
      if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/.test(date)) {
        return type === 'date' ? date.slice(0, 10) : date;
      }
      throw new FilterError(`"${value}" is not a valid date for ${field.name}`);
    }

    return value;
  }

  private splitValues(raw: string): string[] {
    return raw
      .split(',')
      .map((v) => v.trim())
      .filter((v) => v !== '');
  }

  private soqlCondition(fieldPath: string, operator: string, value: unknown): FilterNode {
    return { [fieldPath]: { operator, value } };
  }

  /**
   * Converts one GridBuddy condition into GridMate SOQL filter JSON (§4.4, §5.1–5.4).
   *
   * - `$User.Name` or `$User.Id` on any lookup is the current user's Id.
   * - Several values on a number or date become an `or` of `=`: `in` is always quoted, which fails on numbers.
   * - Several names on a lookup also become an `or` of `=`: GridMate matches a name on a lookup only outside `in`.
   * - `includes` / `excludes` names on a lookup become `in` / `not in` on the name path.
   *
   * Returns `undefined` for a condition that matches everything (e.g. `contains ""`).
   * Throws a `FilterError` when the condition can't be converted.
   */
  // eslint-disable-next-line complexity
  private convertCondition(
    target: ConditionTarget,
    gbOperator: string,
    rawValue: unknown,
    notes: string[]
  ): FilterNode | undefined {
    const resolved = this.resolveField(target.gridObject, target.path);
    if (!resolved) throw new FilterError(`Field ${target.path} doesn't exist on ${target.gridObject}`);

    const { field, path: fieldPath } = resolved;
    const type = field.type;
    const op = this.toGbOperator(gbOperator);
    if (!op) throw new FilterError(`Operator "${String(gbOperator)}" is not supported`);
    if (!field.filterable) throw new FilterError(`Field ${fieldPath} can't be used in a filter`);

    let value = rawValue === null || rawValue === undefined ? '' : String(rawValue).trim();
    if (value.toLowerCase() === 'null') value = '';

    const userToken = /^\$User\.(\w+)(?:\(\))?$/i.exec(value);
    if (userToken) {
      if (op !== 'eq' && op !== 'ne') throw new FilterError(`"${gbOperator} ${value}" is not supported`);
      const userField = userToken[1];
      const token = type === 'reference' && /^(name|id)$/i.test(userField) ? '$USER.Id' : `$USER.${userField}`;
      return this.soqlCondition(fieldPath, op === 'eq' ? '=' : '!=', token);
    }

    if (value.startsWith('$')) {
      if (!DATE_TOKEN.test(value)) throw new FilterError(`Token "${value}" is not supported`);
      if (type !== 'date' && type !== 'datetime')
        throw new FilterError(`Date token "${value}" on non-date field ${fieldPath}`);

      const symbol = op === 'eq' ? '=' : op === 'ne' ? '!=' : op;
      if (!['=', '!=', '>', '>=', '<', '<='].includes(symbol))
        throw new FilterError(`"${gbOperator} ${value}" is not supported`);
      if (/^\$DateTime\.now\(\)$/i.test(value)) notes.push(`"${value}" converted to TODAY (day precision)`);

      const literal = this.dateTokenToSoql(symbol, value);
      return this.soqlCondition(fieldPath, literal.operator, literal.value);
    }

    const quoted = QUOTED_TYPES.has(type);
    const isNumberLike = NUMBER_TYPES.has(type) || ['date', 'datetime', 'boolean', 'time'].includes(type);
    const isPicklist = type === 'picklist' || type === 'combobox' || type === 'multipicklist';

    switch (op) {
      case 'eq':
      case 'ne': {
        const values = this.splitValues(value);
        const eq = op === 'eq';

        if (values.length === 0) {
          notes.push(`"${eq ? 'is blank' : 'is not blank'}" on ${fieldPath} (blank checks are untested in GridMate)`);
          return this.soqlCondition(fieldPath, eq ? '=' : '!=', quoted ? BLANK_QUOTED : BLANK_UNQUOTED);
        }

        const wildcard = values.filter((v) => v.includes('*') && quoted);
        const exact = values.filter((v) => !wildcard.includes(v)).map((v) => this.normalizeValue(field, v));

        const nodes: FilterNode[] = wildcard.map((v) =>
          this.soqlCondition(fieldPath, eq ? 'like' : 'notLike', v.replace(/\*/g, '%'))
        );

        if (exact.length === 1) {
          nodes.push(this.soqlCondition(fieldPath, eq ? '=' : '!=', exact[0]));
        } else if (exact.length > 1 && quoted && type !== 'reference') {
          nodes.push(this.soqlCondition(fieldPath, eq ? 'in' : 'not in', this.inList(exact)));
        } else {
          nodes.push(...exact.map((v) => this.soqlCondition(fieldPath, eq ? '=' : '!=', v)));
        }

        return this.junction(eq ? 'or' : 'and', nodes);
      }

      case 'contains':
      case 'notContains':
      case 'startsWith':
      case 'endsWith': {
        if (isNumberLike) throw new FilterError(`"${gbOperator}" is not supported on ${type} field ${fieldPath}`);

        const values = this.splitValues(value);
        if (values.length === 0) {
          notes.push(`"${gbOperator}" with an empty value on ${fieldPath} matches every record; condition dropped`);
          return undefined;
        }

        const negate = op === 'notContains';
        const nodes = values.map((v) => {
          const pattern = v.replace(/\*/g, '%');
          if (op === 'startsWith') return this.soqlCondition(fieldPath, 'like', `${pattern}%`);
          if (op === 'endsWith') return this.soqlCondition(fieldPath, 'like', `%${pattern}`);
          return this.soqlCondition(fieldPath, negate ? 'notLike' : 'like', pattern);
        });

        return this.junction(negate ? 'and' : 'or', nodes);
      }

      case 'includes':
      case 'excludes': {
        const values = this.splitValues(value);
        if (values.length === 0) throw new FilterError(`"${gbOperator}" without a value on ${fieldPath}`);
        const include = op === 'includes';

        const namePath = type === 'reference' ? this.lookupNamePath(fieldPath, field) : undefined;
        if (namePath) return this.soqlCondition(namePath, include ? 'in' : 'not in', this.inList(values));
        if (!quoted || type === 'reference')
          throw new FilterError(`"${gbOperator}" is not supported on ${type} field ${fieldPath}`);

        if (type === 'multipicklist') {
          return this.soqlCondition(fieldPath, include ? 'includes' : 'excludes', this.inList(values));
        }
        return this.soqlCondition(fieldPath, include ? 'in' : 'not in', this.inList(values));
      }

      default: {
        if (value === '') throw new FilterError(`"${gbOperator}" without a value on ${fieldPath}`);
        if (isPicklist) throw new FilterError(`"${gbOperator}" is not supported on picklist field ${fieldPath}`);
        return this.soqlCondition(fieldPath, op, this.normalizeValue(field, value));
      }
    }
  }

  /** `Filter_By_Ownership_<level>` → an `OwnerId` condition, or `undefined` for "All Records". */
  private ownershipCondition(
    gridObject: string,
    prefix: string,
    ownership: unknown,
    notes: string[]
  ): FilterNode | undefined {
    const value = String(ownership ?? '').trim();
    if (!value || /^all/i.test(value)) return undefined;

    let token: string;
    if (/^(user_s|user's|my) records$/i.test(value)) {
      token = '$USER.Id';
    } else if (/manager/i.test(value)) {
      token = '$USER.ManagerId';
      notes.push(`"${value}" converted to OwnerId = $USER.ManagerId (untested)`);
    } else {
      throw new FilterError(`Ownership "${value}" is not supported`);
    }

    const resolved = this.resolveField(gridObject, `${prefix}OwnerId`);
    if (!resolved) throw new FilterError(`"${value}" needs an OwnerId field on ${gridObject}`);

    return this.soqlCondition(resolved.path, '=', token);
  }

  /**
   * Checks a finished filter, whatever produced it (§7.2). Throws a `FilterError` for the first problem found. A
   * condition may be the shorthand `{"Field":"value"}`.
   */
  private validateFilter(gridObject: string, node: FilterNode): void {
    let semiJoins = 0;

    // eslint-disable-next-line complexity
    const visit = (current: FilterNode, objectName: string): void => {
      for (const [key, body] of Object.entries(current)) {
        if (key === 'and' || key === 'or') {
          if (!Array.isArray(body)) throw new FilterError(`"${key}" must hold an array`);
          for (const item of body as FilterNode[]) {
            if (Object.keys(item).length !== 1)
              throw new FilterError('Each junction element must hold exactly one key');
            visit(item, objectName);
          }
          continue;
        }

        if (key.startsWith('with ')) {
          semiJoins++;
          const cross = body as FilterNode;
          if (cross.operator !== 'with' && cross.operator !== 'without') {
            throw new FilterError(`Cross filter "${key}" has an invalid operator`);
          }
          if (!this.fieldOf(String(cross.childSObject), String(cross.field))) {
            throw new FilterError(
              `Cross filter "${key}": ${String(cross.childSObject)}.${String(cross.field)} doesn't exist`
            );
          }
          visit(cross.value as FilterNode, String(cross.childSObject));
          continue;
        }

        const resolved = this.resolveField(objectName, key);
        if (!resolved) throw new FilterError(`Field ${key} doesn't exist on ${objectName}`);

        const cond = body as FilterNode;
        if (typeof cond !== 'object' || cond === null) continue;
        if ('fieldPath' in cond) throw new FilterError(`fieldPath is not allowed in SOQL filters (${key})`);

        const operator = String(cond.operator);
        if (!SOQL_OPERATORS.has(operator)) throw new FilterError(`Operator "${operator}" is not supported (${key})`);

        const field = resolved.field;
        if ((operator === 'in' || operator === 'not in') && NUMBER_TYPES.has(field.type)) {
          throw new FilterError(`"${operator}" can't be used on number field ${key}`);
        }
        if (operator === 'in' && /^\s*select\s/i.test(String(cond.value))) semiJoins++;

        if (
          (field.type === 'picklist' || field.type === 'multipicklist') &&
          PICKLIST_VALUE_OPERATORS.has(operator) &&
          typeof cond.value === 'string' &&
          cond.value !== BLANK_QUOTED &&
          !cond.value.startsWith('$')
        ) {
          const values = LIST_OPERATORS.has(operator) ? this.parseInList(cond.value) : [cond.value];
          const inactive = values.filter((v) => !this.isActivePicklistValue(field, v));
          if (inactive.length > 0) {
            throw new FilterError(
              `${key}: ${inactive.map((v) => `"${v}"`).join(', ')} is not an active picklist value`
            );
          }
        }
      }
    };

    visit(node, gridObject);

    if (semiJoins > MAX_SEMI_JOINS) {
      throw new FilterError(`${semiJoins} semi-joins; SOQL allows at most ${MAX_SEMI_JOINS}`);
    }
  }

  // ===========================================================================
  // Colour rules (§4.3, §5.6)
  // ===========================================================================

  private paletteColor(value: unknown): string | undefined {
    const raw = String(value ?? '').trim();
    if (/^#[0-9a-f]{3,8}$/i.test(raw)) return raw.toUpperCase();
    const index = Number(raw);
    return Number.isInteger(index) && index >= 1 && index <= PALETTE.length ? PALETTE[index - 1] : undefined;
  }

  /**
   * Converts one `colorCoding` entry to a `Cell_Coloring__c` rule.
   * Throws a `FilterError` with the reason when it can't.
   */
  // eslint-disable-next-line complexity
  private convertColorRule(
    rule: JsonObject,
    resolve: ColumnResolver,
    gridColumns: (gridKey: string) => string[],
    notes: string[]
  ): ConvertedColorRule {
    const governingRef = this.parseFieldRef(String(rule.governingField ?? ''), false);
    const coloredRef = this.parseFieldRef(String(rule.coloredField ?? rule.governingField ?? ''), false);
    if (!governingRef || !coloredRef) throw new FilterError('missing field');

    const governing = resolve(governingRef);
    const colored = resolve(coloredRef);
    if (!governing) throw new FilterError(`${governingRef.raw} is not converted`);
    if (!colored) throw new FilterError(`${coloredRef.raw} is not converted`);
    if (governing.gridKey !== colored.gridKey) {
      throw new FilterError('the governing and coloured fields are on different grids');
    }

    const columns = gridColumns(governing.gridKey);
    if (!columns.includes(governing.column)) throw new FilterError(`${governing.column} is not a column of the grid`);

    const resolved = this.resolveField(governing.gridObject, governing.column);
    if (!resolved) throw new FilterError(`${governing.column} doesn't exist`);
    const field = resolved.field;

    const isRowColor = rule.isColorRow === true || String(rule.isColorRow).toLowerCase() === 'true';
    if (!isRowColor && !columns.includes(colored.column))
      throw new FilterError(`${colored.column} is not a column of the grid`);

    let color = this.paletteColor(rule.color);
    if (!color && rule.textColor !== undefined) {
      color = this.paletteColor(rule.textColor);
      if (color) notes.push('text colour applied as a cell colour');
    }
    if (!color) throw new FilterError(`unknown colour "${String(rule.color ?? rule.textColor)}"`);

    if ([rule.isBold, rule.isItalic, rule.isUnderline].some((v) => v === true))
      notes.push('bold/italic/underline ignored');

    const gbOperator = this.toGbOperator(rule.operator ?? '=');
    const operator = gbOperator ? COLOR_OPERATORS[gbOperator] : undefined;
    if (!operator) throw new FilterError(`operator "${String(rule.operator)}" is not supported`);

    const rawValue: unknown = rule.value;
    const text = rawValue === null || rawValue === undefined ? '' : String(rawValue).trim();
    const type = field.type;
    const condition: JsonObject = { operator };

    if (type === 'boolean') {
      const lower = text.toLowerCase();
      if (lower !== 'true' && lower !== 'false' && lower !== '') throw new FilterError(`"${text}" is not a boolean`);
      condition.value = lower === 'true';
    } else if (text === '') {
      if (operator !== '=' && operator !== '!=') throw new FilterError(`"${operator}" without a value`);
      condition.value = BLANK_COLOR_VALUE;
      notes.push('blank check (untested in the GridMate rule engine)');
    } else if (/^\$User\.(name|id)(\(\))?$/i.test(text)) {
      condition.value = '$USER.Id';
    } else if (text.startsWith('$')) {
      if (/^\$Date\.today\(\)$/i.test(text)) condition.value = 'TODAY()';
      else throw new FilterError(`token "${text}" is not supported`);
    } else if (NUMBER_TYPES.has(type)) {
      if (!Number.isFinite(Number(text))) throw new FilterError(`"${text}" is not a number`);
      condition.value = Number(text);
    } else if ((type === 'picklist' || type === 'multipicklist') && (operator === '=' || operator === '!=')) {
      const values = this.splitValues(text);
      const inactive = values.filter((v) => !this.isActivePicklistValue(field, v));
      if (inactive.length > 0)
        throw new FilterError(`${inactive.map((v) => `"${v}"`).join(', ')} is not an active picklist value`);

      if (type === 'multipicklist') condition.operator = operator === '=' ? 'includes' : 'excludes';
      else condition.operator = operator === '=' ? 'in' : 'not in';
      condition.value = values;
    } else if (operator === 'includes' || operator === 'excludes') {
      condition.value = this.splitValues(text);
    } else {
      condition.value = text;
    }

    if (
      type === 'reference' &&
      typeof condition.value === 'string' &&
      condition.value !== '' &&
      !condition.value.startsWith('$') &&
      !this.looksLikeId(condition.value)
    ) {
      condition.fieldPath = this.lookupNamePath(governing.column, field);
    }

    return {
      gridKey: governing.gridKey,
      columnKey: isRowColor ? '*' : colored.column,
      rule: {
        color,
        label: String(rule.name ?? ''),
        exp: { and: [{ [governing.column]: condition }] },
      },
    };
  }

  // ===========================================================================
  // Charts (§5.8)
  // ===========================================================================

  /** Converts one GridBuddy chart to a `Charts__c` entry. */
  // eslint-disable-next-line complexity
  private convertChart(chart: JsonObject, resolve: ColumnResolver, index: number, notes: string[]): ConvertedChart {
    const gbType = String(chart.type ?? '').toLowerCase();
    const chartType = CHART_TYPES[gbType];
    if (!chartType) throw new ManualChartError(`chart type "${gbType}" has no GridMate equivalent`);

    const xRef = this.parseFieldRef(String(chart.x_wedge ?? ''), false);
    const x = xRef ? resolve(xRef) : undefined;
    if (!x) throw new FilterError(`group-by field ${String(chart.x_wedge)} is not converted`);

    const yRaw = String(chart.y_value ?? '');
    const isCount = /:RECORD_COUNT$/i.test(yRaw) || yRaw === '';

    let aggregateField = 'Id';
    let aggregateOp = 'count';
    let aggregateType = 'number';
    let datasetLabel = 'Record Count';

    if (!isCount) {
      const yRef = this.parseFieldRef(yRaw, false);
      const y = yRef ? resolve(yRef) : undefined;
      if (!y) throw new FilterError(`value field ${yRaw} is not converted`);
      if (y.gridKey !== x.gridKey) throw new FilterError('the group-by and value fields are on different grids');

      const field = this.resolveField(y.gridObject, y.column)?.field;
      if (!field) throw new FilterError(`${y.column} doesn't exist`);

      const gbAggregate = String(chart.y_aggregate ?? chart.aggregate ?? chart.function ?? '').toLowerCase();
      aggregateOp = CHART_AGGREGATES[gbAggregate] ?? 'sum';
      if (!CHART_AGGREGATES[gbAggregate]) notes.push(`aggregate function not found; "sum" used for ${y.column}`);

      aggregateField = aggregateOp === 'count' ? 'Id' : y.column;
      aggregateType = field.type === 'currency' || field.type === 'percent' ? field.type : 'number';
      datasetLabel = aggregateOp === 'count' ? 'Record Count' : `${CHART_OP_LABELS[aggregateOp]} of ${field.label}`;
    }

    if (chart.group_by && String(chart.group_by) !== '0') notes.push('secondary grouping ignored');

    return {
      gridKey: x.gridKey,
      chart: {
        key: `k${index + 1}`,
        title: String(chart.title ?? ''),
        chartType,
        groupByField: x.column,
        aggregateField,
        aggregateOp,
        aggregateType,
        datasetLabel,
        sortBy: null,
        scope: 'all',
      },
    };
  }

  // ===========================================================================
  // Actions (§5.7)
  //
  // The fixtures used to build this have no actions, so the GridBuddy action format is read loosely: any property
  // named like a label, type, URL or display type is used, whether it sits on the Global Meta record itself or in a
  // JSON field of it. Anything not recognised with confidence is reported as manual.
  // ===========================================================================

  /** Lower-cased, namespace- and suffix-free property bag of an action record and its JSON fields. */
  private actionProps(record: JsonObject): { [key: string]: unknown } {
    const props: { [key: string]: unknown } = {};

    const add = (source: JsonObject): void => {
      for (const [key, value] of Object.entries(source)) {
        if (key === 'attributes') continue;
        const name = key
          .replace(/^GBLite__/i, '')
          .replace(/__c$/i, '')
          .replace(/_/g, '')
          .toLowerCase();
        if (props[name] === undefined || props[name] === null || props[name] === '') props[name] = value;

        if (typeof value === 'string' && /^\s*[[{]/.test(value)) {
          const parsed = this.parseJsonProp<unknown>(value, undefined);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) add(parsed as JsonObject);
        }
      }
    };

    add(record);
    return props;
  }

  private firstProp(props: { [key: string]: unknown }, ...names: string[]): string {
    for (const name of names) {
      const value = props[name];
      if (value !== undefined && value !== null && value !== '') return String(value);
    }
    return '';
  }

  private hasActionCondition(props: { [key: string]: unknown }): boolean {
    return Object.entries(props).some(
      ([key, value]) =>
        /condition|criteria|visib|rule/.test(key) &&
        value !== null &&
        value !== '' &&
        value !== false &&
        !(Array.isArray(value) && value.length === 0) &&
        !(typeof value === 'object' && Object.keys(value).length === 0)
    );
  }

  private actionName(label: string, used: Set<string>): string {
    const base = `GB_${label.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'Action'}`;
    let name = base;
    for (let i = 2; used.has(name); i++) name = `${base}_${i}`;
    used.add(name);
    return name;
  }

  /** The action entries of a definition: Global Meta records it references by Id, or inline objects. */
  private referencedActions(actionsProp: unknown, globalMeta: JsonObject[]): JsonObject[] {
    if (actionsProp === undefined || actionsProp === null || actionsProp === '') return [];

    const parsed = this.parseJsonProp<unknown>(actionsProp, actionsProp);
    const inline = Array.isArray(parsed) ? parsed.filter((a) => a && typeof a === 'object') : [];
    if (inline.length > 0) return inline as JsonObject[];

    const ids = new Set((JSON.stringify(parsed).match(ID_IN_TEXT) ?? []).map((id) => id.slice(0, 15)));
    return globalMeta.filter((record) => ids.has(String(record.Id ?? '').slice(0, 15)));
  }

  // eslint-disable-next-line complexity
  private convertActions(actionsProp: unknown, globalMeta: JsonObject[]): ActionConversion {
    const result: ActionConversion = { actions: [], recordActions: [], skipped: [], manual: [], notes: [] };
    const used = new Set<string>();

    for (const record of this.referencedActions(actionsProp, globalMeta)) {
      const props = this.actionProps(record);
      const label = this.firstProp(props, 'label', 'actionlabel', 'buttonlabel', 'name', 'title') || 'Action';
      const type = this.firstProp(props, 'type', 'actiontype', 'kind').toLowerCase();
      const content = this.firstProp(
        props,
        'url',
        'content',
        'actioncontent',
        'value',
        'target',
        'code',
        'script',
        'body'
      );
      const display = this.firstProp(
        props,
        'displaytype',
        'display',
        'scope',
        'actiondisplaytype',
        'context'
      ).toLowerCase();

      if (STANDARD_ACTION.test(label) && !content) {
        result.skipped.push(label);
        continue;
      }

      if (this.hasActionCondition(props)) {
        result.manual.push(`Action "${label}" has record conditions; User Grids can't show actions conditionally`);
        continue;
      }

      if (
        /javascript|\bjs\b/.test(type) ||
        /^\s*javascript:/i.test(content) ||
        /function\s*\(|=>|;\s*$/.test(content)
      ) {
        result.manual.push(`Action "${label}" runs JavaScript`);
        continue;
      }

      const entry: JsonObject = { name: this.actionName(label, used), label };
      const apex = /\/apex\/([A-Za-z0-9_]+(?:__[A-Za-z0-9_]+)?)/.exec(content);
      const lwc = /\/lightning\/cmp\/([A-Za-z0-9]+__[A-Za-z0-9_]+)/.exec(content);
      const flow =
        /\/flow\/([A-Za-z0-9_]+)/.exec(content) ?? (type.includes('flow') ? /^([A-Za-z0-9_]+)$/.exec(content) : null);
      const rowValues = /\{!|\{\{|\[\[/.test(content);
      const quickAction = this.firstProp(props, 'quickaction', 'quickactionname', 'actionname');

      if (/quick ?action/.test(type) && quickAction) {
        entry.name = quickAction;
        result.notes.push(`Action "${label}" needs the GridMate extension package (GridMateQuickActionHandler)`);
      } else if (rowValues) {
        result.manual.push(`Action "${label}" puts row values in its URL (${content})`);
        continue;
      } else if (apex) {
        entry.vfpage = `/apex/${apex[1]}`;
      } else if (lwc) {
        entry.component = 'gmpkg:dataGridCallAddressableLWC';
        entry.attributes = { componentName: lwc[1] };
      } else if (flow) {
        entry.component = 'gmpkg:DataGridCallFlowComponent';
        entry.attributes = { flowName: flow[1], idListParam: 'ids' };
      } else {
        result.manual.push(`Action "${label}"${content ? ` (${content})` : ''} has no GridMate equivalent`);
        continue;
      }

      if (/single|row|record/.test(display)) {
        if (entry.vfpage) entry.recordPage = true;
        result.recordActions.push(entry);
      } else {
        if (/global|none|no ?selection/.test(display)) entry.global = true;
        result.actions.push(entry);
      }
    }

    if (result.actions.length + result.recordActions.length > 0) {
      result.notes.push('Converted actions are unverified against real GridBuddy action records; test each one');
    }

    return result;
  }

  // ===========================================================================
  // Naming and small helpers
  // ===========================================================================

  /** `Course_Year__c` → `Course_Year`; namespaced `ns__Doc__c` → `ns_Doc`. */
  private objectToken(objectName: string): string {
    return this.sanitize(objectName.replace(/__c$/i, ''));
  }

  private sanitize(value: string): string {
    return value
      .normalize('NFKD')
      .replace(/[^A-Za-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
  }

  private developerName(gridName: string, versionSuffix?: string): string {
    return `GB_${this.sanitize(gridName)}${versionSuffix ? `_${this.sanitize(versionSuffix)}` : ''}`;
  }

  private toBool(value: unknown): boolean {
    return value === true || String(value).toLowerCase() === 'true';
  }

  private perm(value: boolean): Permission {
    return value ? 'Enable' : 'Disable';
  }

  private splitList(value: unknown): string[] {
    return String(value ?? '')
      .split(/[,;]/)
      .map((v) => v.trim())
      .filter(Boolean);
  }

  // ===========================================================================
  // Report
  // ===========================================================================

  private escapeCell(text: string): string {
    return text.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
  }
}
