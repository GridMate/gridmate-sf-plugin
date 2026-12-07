/* eslint-disable camelcase */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { expect } from '@oclif/test';
import GridBuddyMigrate, {
  ColumnResolver,
  ConversionResult,
  ConvertedColorRule,
  FilterError,
  GridBuddyExportFile,
  GridBuddyMigrateResult,
  ManualChartError,
  UserGridFile,
} from '../../../../src/commands/gmpkg/gridbuddy/migrate';
import {
  FakeConnection,
  fakeConnection,
  field,
  issuesOf,
  loadedMigrate,
  loadFixture,
  lookup,
  migrateCommand,
  picklist,
  schemaSpecFromFixture,
  test,
} from './helpers';

async function convertFixture(file: GridBuddyExportFile, overrides = {}): Promise<ConversionResult> {
  return migrateCommand(schemaSpecFromFixture(file, overrides))['convertGridBuddy'](file);
}

function grid(result: ConversionResult, object: string): UserGridFile {
  const found = result.grids.find((g) => g.objectApiName === object);
  if (!found) throw new Error(`no ${object} grid`);
  return found;
}

describe('gmpkg gridbuddy migrate', () => {
  describe('filters (§4.4, §5.1–5.4)', () => {
    let cmd: GridBuddyMigrate;

    before(async () => {
      cmd = await loadedMigrate({
        Contact: {
          fields: [
            field('Id', 'id'),
            field('Name'),
            field('Email', 'email'),
            lookup('OwnerId', ['User'], 'Owner'),
            lookup('AccountId', ['Account'], 'Account'),
            lookup('PM__c', ['User'], 'PM__r'),
            picklist('Status__c', ['Active', 'Inactive', 'Paused', "Won't Say"], ['Legacy']),
            picklist('Interests__c', ['Academic', 'Sports'], [], 'multipicklist'),
            field('Score__c', 'double'),
            field('Birthdate', 'date'),
            field('LastSeen__c', 'datetime'),
            field('Accepted__c', 'boolean'),
            field('Notes__c', 'textarea', { filterable: false }),
          ],
          childRelationships: [{ childSObject: 'Task', field: 'WhoId', relationshipName: 'Tasks' }],
        },
        Account: {
          fields: [field('Name'), picklist('Industry', ['Banking', 'Retail']), lookup('OwnerId', ['User'], 'Owner')],
        },
        User: { fields: [field('Name'), lookup('ManagerId', ['User'], 'Manager')] },
        Task: {
          fields: [field('Subject'), field('ActivityDate', 'date'), lookup('WhoId', ['Contact', 'Lead'], 'Who')],
        },
      });
    });

    const convert = (fieldPath: string, operator: string, value: unknown, notes: string[] = []): unknown =>
      cmd['convertCondition']({ gridObject: 'Contact', path: fieldPath }, operator, value, notes);

    describe('conditions (§4.4)', () => {
      it('picklist equals one value → =', () => {
        expect(convert('Status__c', 'equals', 'Active')).to.deep.equal({
          Status__c: { operator: '=', value: 'Active' },
        });
      });

      it('picklist equals a list → in, value as a string', () => {
        expect(convert('Status__c', 'equals', 'Active, Paused')).to.deep.equal({
          Status__c: { operator: 'in', value: "('Active','Paused')" },
        });
      });

      it('picklist not equal to a list → not in', () => {
        expect(convert('Status__c', 'not equal to', 'Active,Paused,')).to.deep.equal({
          Status__c: { operator: 'not in', value: "('Active','Paused')" },
        });
      });

      it('escapes quotes inside in lists', () => {
        expect(convert('Status__c', 'equals', "Won't Say, Active")).to.deep.equal({
          Status__c: { operator: 'in', value: "('Won\\'t Say','Active')" },
        });
      });

      it('multi-select includes → includes', () => {
        expect(convert('Interests__c', 'includes', 'Academic, Sports')).to.deep.equal({
          Interests__c: { operator: 'includes', value: "('Academic','Sports')" },
        });
      });

      it('includes on a single-select picklist → in', () => {
        expect(convert('Status__c', 'includes', 'Active')).to.deep.equal({
          Status__c: { operator: 'in', value: "('Active')" },
        });
      });

      it('contains → like with the raw value (the server adds %)', () => {
        expect(convert('Name', 'contains', 'smith')).to.deep.equal({ Name: { operator: 'like', value: 'smith' } });
      });

      it('contains a list → or of like', () => {
        expect(convert('Name', 'contains', 'a, b')).to.deep.equal({
          or: [{ Name: { operator: 'like', value: 'a' } }, { Name: { operator: 'like', value: 'b' } }],
        });
      });

      it('does not contain a list → and of notLike', () => {
        expect(convert('Name', 'does not contain', 'a, b')).to.deep.equal({
          and: [{ Name: { operator: 'notLike', value: 'a' } }, { Name: { operator: 'notLike', value: 'b' } }],
        });
      });

      it('starts with / ends with → like x% / %x', () => {
        expect(convert('Name', 'starts with', 'Jo')).to.deep.equal({ Name: { operator: 'like', value: 'Jo%' } });
        expect(convert('Name', 'ends with', 'son')).to.deep.equal({ Name: { operator: 'like', value: '%son' } });
      });

      it('a * wildcard in equals → like with %', () => {
        expect(convert('Name', 'equals', 'House*')).to.deep.equal({ Name: { operator: 'like', value: 'House%' } });
      });

      it('$User.Name() on a User lookup → $USER.Id', () => {
        expect(convert('OwnerId', 'equals', '$User.Name()')).to.deep.equal({
          OwnerId: { operator: '=', value: '$USER.Id' },
        });
      });

      it('text compared against a lookup stays on the lookup (the server moves it to the name field)', () => {
        expect(convert('PM__c', 'contains', 'Tucci')).to.deep.equal({ PM__c: { operator: 'like', value: 'Tucci' } });
        expect(convert('PM__c', 'equals', 'Ann Lee, Bo Chan')).to.deep.equal({
          or: [{ PM__c: { operator: '=', value: 'Ann Lee' } }, { PM__c: { operator: '=', value: 'Bo Chan' } }],
        });
      });

      it('numbers never use in: a list becomes an or of =', () => {
        expect(convert('Score__c', 'equals', '1, 2')).to.deep.equal({
          or: [{ Score__c: { operator: '=', value: '1' } }, { Score__c: { operator: '=', value: '2' } }],
        });
      });

      it('booleans are lower-cased', () => {
        expect(convert('Accepted__c', 'equals', 'True')).to.deep.equal({
          Accepted__c: { operator: '=', value: 'true' },
        });
      });

      it('dates pass through; datetimes accept ISO values; a date on a datetime gets a time', () => {
        expect(convert('Birthdate', 'less or equal', '2025-09-30')).to.deep.equal({
          Birthdate: { operator: '<=', value: '2025-09-30' },
        });
        expect(convert('LastSeen__c', 'greater than', '2024-08-31T17:00:00Z')).to.deep.equal({
          LastSeen__c: { operator: '>', value: '2024-08-31T17:00:00Z' },
        });
        expect(convert('LastSeen__c', 'greater or equal', '2024-08-31')).to.deep.equal({
          LastSeen__c: { operator: '>=', value: '2024-08-31T00:00:00.000Z' },
        });
      });

      it('$Date.today()-N → N_DAYS_AGO:N', () => {
        expect(convert('Birthdate', 'greater or equal', '$Date.today()-30')).to.deep.equal({
          Birthdate: { operator: '>=', value: 'N_DAYS_AGO:30' },
        });
      });

      it('a parent path keeps its exact case', () => {
        expect(convert('account.industry', 'equals', 'Banking')).to.deep.equal({
          'Account.Industry': { operator: '=', value: 'Banking' },
        });
      });

      it('blank checks: "" for quoted types, null for unquoted types, with a note', () => {
        const notes: string[] = [];
        expect(convert('Email', 'equals', '', notes)).to.deep.equal({ Email: { operator: '=', value: '' } });
        expect(convert('Birthdate', 'not equal to', 'null', notes)).to.deep.equal({
          Birthdate: { operator: '!=', value: 'null' },
        });
        expect(notes).to.have.length(2);
      });

      it('contains with an empty value is dropped (it matches everything)', () => {
        const notes: string[] = [];
        expect(convert('Name', 'contains', '', notes)).to.equal(undefined);
        expect(notes).to.have.length(1);
      });

      it('rejects what it cannot convert', () => {
        expect(() => convert('Missing__c', 'equals', 'x')).to.throw(FilterError, "doesn't exist");
        expect(() => convert('Name', 'between', 'x')).to.throw(FilterError, 'not supported');
        expect(() => convert('Notes__c', 'contains', 'x')).to.throw(FilterError, "can't be used in a filter");
        expect(() => convert('Score__c', 'contains', '1')).to.throw(FilterError);
        expect(() => convert('Score__c', 'equals', 'abc')).to.throw(FilterError, 'not a number');
        expect(() => convert('Birthdate', 'equals', '$Date.thisMonth()')).to.throw(FilterError, 'not supported');
      });
    });

    describe('date tokens (§5.4)', () => {
      const cases: Array<[string, string, string, string]> = [
        ['>=', '$Date.today()', '>=', 'TODAY'],
        ['>=', '$Date.today()-1', '>=', 'YESTERDAY'],
        ['<', '$DateTime.now()-7', '<', 'N_DAYS_AGO:7'],
        ['>', '$Date.today()+7', '>', 'NEXT_N_DAYS:7'],
        ['<=', '$Date.today()+7', '<=', 'NEXT_N_DAYS:7'],
        ['>=', '$Date.today()+7', '>', 'NEXT_N_DAYS:6'],
        ['<', '$Date.today()+7', '<=', 'NEXT_N_DAYS:6'],
        ['>=', '$Date.today()+1', '>', 'TODAY'],
        ['=', '$Date.today()+1', '=', 'TOMORROW'],
      ];

      for (const [op, token, expectedOp, expectedValue] of cases) {
        it(`${op} ${token} → ${expectedOp} ${expectedValue}`, () => {
          expect(cmd['dateTokenToSoql'](op, token)).to.deep.equal({ operator: expectedOp, value: expectedValue });
        });
      }

      it('= today+N (N > 1) has no literal', () => {
        expect(() => cmd['dateTokenToSoql']('=', '$Date.today()+5')).to.throw(FilterError);
      });
    });

    describe('ownership', () => {
      it('User_s Records → OwnerId = $USER.Id', () => {
        expect(cmd['ownershipCondition']('Contact', '', 'User_s Records', [])).to.deep.equal({
          OwnerId: { operator: '=', value: '$USER.Id' },
        });
      });

      it('All Records → nothing', () => {
        expect(cmd['ownershipCondition']('Contact', '', 'All Records', [])).to.equal(undefined);
      });

      it("Manager's records → $USER.ManagerId, flagged as untested", () => {
        const notes: string[] = [];
        expect(cmd['ownershipCondition']('Contact', 'Account.', "Manager's Records", notes)).to.deep.equal({
          'Account.OwnerId': { operator: '=', value: '$USER.ManagerId' },
        });
        expect(notes[0]).to.contain('untested');
      });

      it('fails on an object without OwnerId', () => {
        expect(() => cmd['ownershipCondition']('Task', '', 'User_s Records', [])).to.throw(FilterError);
      });
    });

    describe('logic', () => {
      it('parses nested AND/OR', () => {
        expect(cmd['parseLogic']('(1 AND 2 AND 5 AND (3 OR 4)) AND 6')).to.deep.equal({
          op: 'and',
          children: [
            {
              op: 'and',
              children: [{ leaf: 1 }, { leaf: 2 }, { leaf: 5 }, { op: 'or', children: [{ leaf: 3 }, { leaf: 4 }] }],
            },
            { leaf: 6 },
          ],
        });
      });

      it('rejects NOT and broken expressions', () => {
        expect(() => cmd['parseLogic']('1 AND NOT 2')).to.throw(FilterError, 'NOT');
        expect(() => cmd['parseLogic']('(1 AND 2')).to.throw(FilterError);
        expect(() => cmd['parseLogic']('1 2')).to.throw(FilterError);
      });

      it('builds one key per junction element and flattens same-kind junctions', () => {
        const filter = {
          FilterField_1a: 'Contact:Name:STRING',
          FilterOperator_1a: 'contains',
          FilterValue_1a: 'a',
          FilterField_1b: 'Contact:Status__c:PICKLIST',
          FilterOperator_1b: 'equals',
          FilterValue_1b: 'Active',
          FilterField_1c: 'Contact:Score__c:DOUBLE',
          FilterOperator_1c: 'greater than',
          FilterValue_1c: '3',
          Advanced_Filter_1: '(1 and 2) AND 3',
        };
        const node = cmd['buildLevelFilter'](filter, 1, (c) => convert(c.ref.field, c.operator, c.value) as object, []);
        expect(node).to.deep.equal({
          and: [
            { Name: { operator: 'like', value: 'a' } },
            { Status__c: { operator: '=', value: 'Active' } },
            { Score__c: { operator: '>', value: '3' } },
          ],
        });
      });

      it('ANDs conditions missing from the logic, with a note', () => {
        const notes: string[] = [];
        const filter = {
          FilterField_1a: 'Contact:Name:STRING',
          FilterOperator_1a: 'equals',
          FilterValue_1a: 'a',
          FilterField_1b: 'Contact:Email:EMAIL',
          FilterOperator_1b: 'equals',
          FilterValue_1b: 'b',
          Advanced_Filter_1: '1',
        };
        const node = cmd['buildLevelFilter'](
          filter,
          1,
          (c) => convert(c.ref.field, c.operator, c.value) as object,
          notes
        );
        expect(node).to.deep.equal({
          and: [{ Name: { operator: '=', value: 'a' } }, { Email: { operator: '=', value: 'b' } }],
        });
        expect(notes).to.have.length(1);
      });

      it('junction drops empty parts and unwraps single items', () => {
        expect(cmd['junction']('and', [undefined, { A: 1 }])).to.deep.equal({ A: 1 });
        expect(cmd['junction']('and', [{ and: [{ A: 1 }] }, { or: [] }, { B: 2 }])).to.deep.equal({
          and: [{ A: 1 }, { B: 2 }],
        });
      });
    });

    describe('validation (§7.2)', () => {
      const valid = (node: object): void => cmd['validateFilter']('Contact', node);

      it('accepts a well-formed filter with a cross filter', () => {
        expect(() =>
          valid({
            and: [
              { Status__c: { operator: 'in', value: "('Active','Paused')" } },
              {
                'with Tasks': {
                  operator: 'with',
                  field: 'WhoId',
                  childSObject: 'Task',
                  value: { and: [{ ActivityDate: { operator: '>=', value: 'LAST_N_DAYS:30' } }] },
                },
              },
            ],
          })
        ).to.not.throw();
      });

      it('rejects inactive or unknown picklist values', () => {
        expect(() => valid({ and: [{ Status__c: { operator: 'in', value: "('Active','Legacy')" } }] })).to.throw(
          FilterError,
          '"Legacy" is not an active picklist value'
        );
        expect(() => valid({ and: [{ Status__c: { operator: '=', value: 'Nope' } }] })).to.throw(FilterError);
      });

      it('rejects unknown fields, unknown operators, fieldPath and in on numbers', () => {
        expect(() => valid({ and: [{ Nope__c: { operator: '=', value: 'x' } }] })).to.throw(FilterError);
        expect(() => valid({ and: [{ Name: { operator: 'starts with', value: 'x' } }] })).to.throw(FilterError);
        expect(() => valid({ and: [{ Name: { operator: '=', value: 'x', fieldPath: 'Name' } }] })).to.throw(
          FilterError
        );
        expect(() => valid({ and: [{ Score__c: { operator: 'in', value: "('1')" } }] })).to.throw(
          FilterError,
          'number'
        );
      });

      it('rejects several keys in one junction element', () => {
        expect(() =>
          valid({ or: [{ Name: { operator: '=', value: 'a' }, Email: { operator: '=', value: 'b' } }] })
        ).to.throw(FilterError);
      });

      it('allows at most 2 semi-joins', () => {
        const cross = { operator: 'with', field: 'WhoId', childSObject: 'Task', value: { and: [] as object[] } };
        expect(() => valid({ and: [{ 'with Tasks': cross }, { 'with Tasks': cross }] })).to.not.throw();
        expect(() =>
          valid({
            and: [
              { 'with Tasks': cross },
              { 'with Tasks': cross },
              { OwnerId: { operator: 'in', value: 'SELECT Id FROM User' } },
            ],
          })
        ).to.throw(FilterError, 'semi-joins');
      });
    });

    it('inList / parseInList round-trip', () => {
      const values = ["O'Brien", 'a\\b', 'plain'];
      expect(cmd['parseInList'](cmd['inList'](values))).to.deep.equal(values);
    });
  });

  describe('colours, charts and actions', () => {
    let cmd: GridBuddyMigrate;
    const columns = ['Name', 'StageName', 'Amount', 'IsWon', 'OwnerId', 'Account.Name', 'CloseDate'];

    // Parent fields → grid "parent"; `Task:<Field>:WhatId` → grid "task".
    const resolve: ColumnResolver = (ref) => {
      if (ref.object === 'Task') return { gridKey: 'task', gridObject: 'Task', column: ref.field };
      const column = ref.link === 'unrelated' ? `Account.${ref.field}` : ref.field;
      return cmd['resolveField']('Opportunity', column)
        ? { gridKey: 'parent', gridObject: 'Opportunity', column }
        : undefined;
    };
    const gridColumns = (key: string): string[] => (key === 'parent' ? columns : ['Subject']);

    before(async () => {
      cmd = await loadedMigrate({
        Opportunity: {
          fields: [
            field('Name'),
            picklist('StageName', ['Prospecting', 'Closed Won'], ['Old Stage']),
            field('Amount', 'currency', { label: 'Amount' }),
            field('IsWon', 'boolean'),
            field('CloseDate', 'date'),
            lookup('OwnerId', ['User'], 'Owner'),
            lookup('AccountId', ['Account'], 'Account'),
          ],
        },
        Account: { fields: [field('Name', 'string', { nameField: true })] },
        User: { fields: [field('Name', 'string', { nameField: true })] },
        Task: { fields: [field('Subject')] },
      });
    });

    describe('colours (§4.3, §5.6)', () => {
      const rule = (extra: object): object => ({
        name: 'Rule',
        governingField: 'Opportunity:StageName',
        coloredField: 'Opportunity:StageName',
        color: '4',
        isColorRow: false,
        operator: '=',
        value: 'Closed Won',
        ...extra,
      });
      const convert = (extra: object, notes: string[] = []): ConvertedColorRule =>
        cmd['convertColorRule'](rule(extra), resolve, gridColumns, notes);

      it('maps palette numbers to colours', () => {
        expect(cmd['paletteColor']('1')).to.equal('#EE7A76');
        expect(cmd['paletteColor'](10)).to.equal('#D8D8D8');
        expect(cmd['paletteColor']('11')).to.equal(undefined);
      });

      it('picklist = → in with a JSON array', () => {
        expect(convert({})).to.deep.equal({
          gridKey: 'parent',
          columnKey: 'StageName',
          rule: {
            color: '#A1F49F',
            label: 'Rule',
            exp: { and: [{ StageName: { operator: 'in', value: ['Closed Won'] } }] },
          },
        });
      });

      it('whole-row colouring uses *', () => {
        expect(convert({ isColorRow: true }).columnKey).to.equal('*');
      });

      it('booleans are real booleans; numbers are numbers', () => {
        expect(
          convert({ governingField: 'Opportunity:IsWon', coloredField: 'Opportunity:IsWon', value: false }).rule.exp
        ).to.deep.equal({
          and: [{ IsWon: { operator: '=', value: false } }],
        });
        expect(
          convert({
            governingField: 'Opportunity:Amount',
            coloredField: 'Opportunity:Amount',
            operator: '<=',
            value: '99',
          }).rule.exp
        ).to.deep.equal({
          and: [{ Amount: { operator: '<=', value: 99 } }],
        });
      });

      it('$Date.today() → TODAY()', () => {
        expect(
          convert({
            governingField: 'Opportunity:CloseDate',
            coloredField: 'Opportunity:CloseDate',
            operator: '<',
            value: '$Date.today()',
          }).rule.exp
        ).to.deep.equal({ and: [{ CloseDate: { operator: '<', value: 'TODAY()' } }] });
      });

      it('a name compared against a lookup carries fieldPath', () => {
        expect(
          convert({ governingField: 'Opportunity:OwnerId', coloredField: 'Opportunity:OwnerId', value: 'Ann Lee' }).rule
            .exp
        ).to.deep.equal({
          and: [{ OwnerId: { operator: '=', value: 'Ann Lee', fieldPath: 'Owner.Name' } }],
        });
      });

      it('blank checks and text colours are converted with a note', () => {
        const notes: string[] = [];
        const result = convert({ value: '', color: undefined, textColor: '2' }, notes);
        expect(result.rule.color).to.equal('#F4BC82');
        expect(result.rule.exp).to.deep.equal({ and: [{ StageName: { operator: '=', value: '' } }] });
        expect(notes).to.have.length(2);
      });

      it('an operator-less rule is treated as =', () => {
        expect(convert({ operator: undefined }).rule.exp).to.deep.equal({
          and: [{ StageName: { operator: 'in', value: ['Closed Won'] } }],
        });
      });

      it('rejects inactive picklist values, fields on different grids and non-column fields', () => {
        expect(() => convert({ value: 'Old Stage' })).to.throw(FilterError, 'active');
        expect(() => convert({ coloredField: 'Task:Subject:WhatId' })).to.throw(FilterError, 'different grids');
        expect(() => convert({ governingField: 'Opportunity:AccountId', coloredField: 'Opportunity:Name' })).to.throw(
          FilterError,
          'not a column'
        );
      });
    });

    describe('charts (§5.8)', () => {
      it('donut with a record count → doughnut, count of Id', () => {
        const chart = {
          type: 'donut',
          title: 'By stage',
          x_wedge: 'Opportunity:StageName',
          y_value: 'Opportunity:RECORD_COUNT',
          group_by: '0',
        };
        expect(cmd['convertChart'](chart, resolve, 0, [])).to.deep.equal({
          gridKey: 'parent',
          chart: {
            key: 'k1',
            title: 'By stage',
            chartType: 'doughnut',
            groupByField: 'StageName',
            aggregateField: 'Id',
            aggregateOp: 'count',
            aggregateType: 'number',
            datasetLabel: 'Record Count',
            sortBy: null,
            scope: 'all',
          },
        });
      });

      it('bar with a currency field → sum, currency', () => {
        const notes: string[] = [];
        const { chart } = cmd['convertChart'](
          { type: 'bar', title: 'Pipeline', x_wedge: 'Opportunity:StageName', y_value: 'Opportunity:Amount' },
          resolve,
          1,
          notes
        );
        expect(chart).to.include({
          chartType: 'bar',
          aggregateField: 'Amount',
          aggregateOp: 'sum',
          aggregateType: 'currency',
          datasetLabel: 'Sum of Amount',
        });
        expect(notes).to.have.length(1);
      });

      it('tiles are manual', () => {
        expect(() => cmd['convertChart']({ type: 'tile', x_wedge: 'Opportunity:StageName' }, resolve, 0, [])).to.throw(
          ManualChartError
        );
      });
    });

    describe('actions (§5.7)', () => {
      const meta = (id: string, extra: object): object => ({ Id: id, Name: `Action ${id}`, ...extra });

      it('reads Global Meta records referenced by Id from the definition', () => {
        const globalMeta = [
          meta('a0X000000000001AAA', {
            GBLite__Content__c: JSON.stringify({ label: 'Print', type: 'url', url: '/apex/PrintPage' }),
          }),
          meta('a0X000000000002AAA', {
            GBLite__Content__c: JSON.stringify({ label: 'Unused', type: 'url', url: '/apex/Other' }),
          }),
        ];
        const result = cmd['convertActions']('a0X000000000001', globalMeta);
        expect(result.actions).to.deep.equal([{ name: 'GB_Print', label: 'Print', vfpage: '/apex/PrintPage' }]);
      });

      it('converts flows, addressable components and row actions; skips standard actions', () => {
        const result = cmd['convertActions'](
          [
            { label: 'Edit', type: 'edit' },
            { label: 'Launch', type: 'flow', url: '/flow/My_Flow' },
            { label: 'Open Cmp', type: 'url', url: '/lightning/cmp/c__myCmp', displayType: 'single' },
          ],
          []
        );
        expect(result.skipped).to.deep.equal(['Edit']);
        expect(result.actions).to.deep.equal([
          {
            name: 'GB_Launch',
            label: 'Launch',
            component: 'gmpkg:DataGridCallFlowComponent',
            attributes: { flowName: 'My_Flow', idListParam: 'ids' },
          },
        ]);
        expect(result.recordActions).to.deep.equal([
          {
            name: 'GB_Open_Cmp',
            label: 'Open Cmp',
            component: 'gmpkg:dataGridCallAddressableLWC',
            attributes: { componentName: 'c__myCmp' },
          },
        ]);
      });

      it('reports JavaScript, row values in URLs, external URLs and conditional actions as manual', () => {
        const result = cmd['convertActions'](
          [
            { label: 'Script', type: 'javascript', content: 'alert(1);' },
            { label: 'Merge', type: 'url', url: 'https://example.com/?name={!Name}' },
            { label: 'External', type: 'url', url: 'https://example.com' },
            { label: 'Conditional', type: 'url', url: '/apex/X', visibilityCondition: 'StageName = Won' },
          ],
          []
        );
        expect(result.actions).to.have.length(0);
        expect(result.manual).to.have.length(4);
      });

      it('nothing to do without actions', () => {
        expect(cmd['convertActions']('', [])).to.deep.equal({
          actions: [],
          recordActions: [],
          skipped: [],
          manual: [],
          notes: [],
        });
      });
    });
  });

  describe('conversion of the fixture rows', () => {
    describe('definition parsing', () => {
      it('numbers levels from filters first, then by column order', () => {
        const file = loadFixture('participating-student-assignment');
        const model = migrateCommand()['parseDefinition'](file.GBLite__Grid_Name__c, file.GBLite__Definition__c, []);
        expect(model.levels.map((l) => [l.index, l.key, l.kind])).to.deep.equal([
          [1, 'Summer_Program__c', 'parent'],
          [2, 'CoFo_SIS__Document__c:Summer_Program_Participation__c', 'child'],
          [3, 'Task:WhatId', 'child'],
        ]);
      });
    });

    describe('HS Activities by Contact: parent + Task child, admin and user filters', () => {
      let result: ConversionResult;
      let parent: UserGridFile;
      let task: UserGridFile;

      before(async () => {
        result = await convertFixture(loadFixture('hs-activities-by-contact'));
        parent = result.grids[0];
        task = grid(result, 'Task');
      });

      it('writes a parent and a child grid with deterministic names', () => {
        expect(result.grids.map((g) => g.fullName)).to.deep.equal([
          'GB_HS_Activities_by_Contact',
          'GB_HS_Activities_by_Contact_Task',
        ]);
        expect(parent.label).to.equal('HS Activities by Contact');
        expect(task.label).to.equal('HS Activities by Contact - Related');
        expect(parent.description).to.equal(
          'Migrated from GridBuddy "HS Activities by Contact" (GB-0074, version 301)'
        );
        expect(parent.owner).to.deep.equal({ Id: '005000000000028AAA', username: 'grid.owner@example.com' });
      });

      it('maps the grid settings (§4.1), with per-object crudSettings overrides', () => {
        // crudSettings.Contact: Is_Editable = false, Is_Createable = false; Task inherits the grid (editable).
        expect(parent).to.include({
          inlineUpdate: 'Disable',
          modalUpdate: 'Disable',
          inlineCreate: 'Disable',
          inlineDelete: 'Disable',
          massDelete: 'Disable',
          enableExport: 'Enable',
          enalbleImport: 'Disable',
          enableUserFilter: 'Enable',
          gridExplorer: 'Enable',
          denstity: 'compact',
          pageSize: 100,
          showRecordDetails: true,
          relatedLayout: 'Accordion',
        });
        expect(parent.defaultMode).to.equal(undefined); // Edit_By_Default, but the parent is not editable
        expect(task).to.include({ inlineUpdate: 'Enable', modalCreate: 'Enable', defaultMode: 'edit' });
      });

      it('splits columns by level and writes read-only lookups under both names (§5.5)', () => {
        expect(parent.columns).to.have.length(11);
        expect(parent.columns.slice(0, 3)).to.deep.equal(['Name', 'Site_Location__c', 'CoFo_SIS__Status__c']);
        expect(task.columns[0]).to.equal('ActivityDate');
        expect(parent.readOnlyFields).to.include.members(['Name', 'OwnerId', 'Owner.Name']);
        expect(task.readOnlyFields).to.deep.equal(['WhatId', 'What.Name']);
        expect(parent.columnStyle).to.deep.equal({ gm__header: 'width:120px;' }); // eslint-disable-line camelcase
      });

      it('puts the Default filter criteria, sort and grouping on the grids', () => {
        expect(parent.filter).to.deep.equal({
          type: 'Advanced',
          value: {
            and: [
              {
                CoFo_SIS__Type__c: {
                  operator: 'in',
                  value:
                    "('Interviewed Sophomore','High School Sophomore','High School Junior','High School Senior','Applicant')",
                },
              },
              { CoFo_SIS__Status__c: { operator: '!=', value: 'Inactive' } },
              { OwnerId: { operator: '=', value: '$USER.Id' } },
            ],
          },
        });
        expect(parent.sort).to.deep.equal([{ fieldApiName: 'Name', order: 'asc' }]);
        expect(parent.groupBy).to.deep.equal(['CoFo_SIS__Type__c']);
        expect(parent.multiLevelGrouping).to.equal(undefined);

        expect(task.filter.value).to.deep.equal({
          and: [{ ActivityDate: { operator: '>=', value: 'N_DAYS_AGO:30' } }],
        });
        expect(task.sort).to.deep.equal([{ fieldApiName: 'ActivityDate', order: 'desc' }]);
      });

      it('links the child grid with $recordId (§5.9)', () => {
        expect(parent.related).to.deep.equal([
          {
            type: 'GM - User Grid',
            key: 'Tasks',
            label: 'Tasks',
            component: 'gmpkg:UserDataGridComponent',
            attributes: {
              userGridApiName: 'GB_HS_Activities_by_Contact_Task',
              adminFilter: '{"WhoId":{"operator":"=","value":"$recordId"}}',
              density: 'compact',
            },
          },
        ]);
      });

      it('turns other admin filters and saved filters into User Filters, criteria only', () => {
        const names = parent.userFilters?.map((u) => u.name) ?? [];
        expect(names).to.include.members(['All Seniors', 'Completed', 'Open', 'My HS Activities by Contact']);
        expect(names).to.not.include('Default filter');

        const open = parent.userFilters?.find((u) => u.name === 'Open');
        expect(open?.filter).to.deep.equal({
          and: [
            {
              CoFo_SIS__Type__c: {
                operator: 'in',
                value: "('High School Sophomore','High School Junior','High School Senior')",
              },
            },
            {
              CoFo_SIS__Status__c: {
                operator: 'in',
                value: "('Engaged','Partial Disengagement','No Contact Disengagement','Paused')",
              },
            },
            { OwnerId: { operator: '=', value: '$USER.Id' } },
          ],
        });
        expect(JSON.stringify(parent.userFilters)).to.not.match(/Order_By|sort|groupBy/i);
      });

      it('puts child-level criteria in a User Filter of the child grid, under the same name', () => {
        expect(task.userFilters?.find((u) => u.name === 'Open')?.filter).to.deep.equal({
          and: [{ Status: { operator: '!=', value: 'Completed' } }],
        });
        for (const name of task.userFilters?.map((u) => u.name) ?? []) {
          expect(parent.userFilters?.map((u) => u.name)).to.include(name);
        }
      });

      it('keeps one copy of identical filters and suffixes same-name filters with the owner', () => {
        const names = parent.userFilters?.map((u) => u.name) ?? [];
        expect(new Set(names).size).to.equal(names.length);
        expect(names.filter((n) => n.startsWith('My HS Activities by Contact'))).to.deep.equal([
          'My HS Activities by Contact',
          'My HS Activities by Contact (User C)',
          'My HS Activities by Contact (User D)',
          'My HS Activities by Contact (User E)',
          'My HS Activities by Contact (User F)',
          'My HS Activities by Contact (User G)',
          // Same parent criteria as another copy, but different child criteria: kept.
          'My HS Activities by Contact (User H)',
        ]);
      });

      it('converts colour rules onto the child grid', () => {
        expect(task.cellColoring?.Status).to.deep.equal([
          {
            color: '#EE7A76',
            label: 'Not Started',
            exp: { and: [{ Status: { operator: 'in', value: ['Not Started'] } }] },
          },
          {
            color: '#E7EF8A',
            label: 'In Progress',
            exp: { and: [{ Status: { operator: 'in', value: ['In Progress'] } }] },
          },
        ]);
      });

      it('renders a report with the manual items', () => {
        const report = migrateCommand()['renderReport'](result);
        expect(report).to.contain('# GridBuddy migration report: HS Activities by Contact');
        expect(report).to.contain(
          '| `GB_HS_Activities_by_Contact_Task` | HS Activities by Contact - Related | Task | 14 |'
        );
        expect(report).to.contain('quick filters');
        expect(report).to.contain('page placement is manual');
      });
    });

    describe('Update Contact Owner: unrelated Account joined on AccountId', () => {
      let parent: UserGridFile;

      before(async () => {
        parent = (await convertFixture(loadFixture('update-contact-owner'))).grids[0];
      });

      it('turns unrelated columns into parent paths and Account:Id into the lookup', () => {
        expect(parent.columns).to.deep.equal([
          'Name',
          'CoFo_SIS__Type__c',
          'OwnerId',
          'Account.OwnerId',
          'High_School_Mentor__c',
          'College_Access_Advisor__c',
          'Account.Name',
          'CoFo_SIS__Status__c',
          'CoFo_SIS__High_School_Formula__c',
          'Site_Location__c',
          'AccountId',
        ]);
      });

      it('applies label overrides to the right columns', () => {
        expect(parent.customLabels).to.deep.equal({
          'Account.OwnerId': 'Household Account Owner',
          'Account.Name': 'Household Account Name',
          College_Access_Advisor__c: 'Transition Mentor',
        });
      });

      it('filters parents by the unrelated object (Filter_Parent_By_Unrelated)', () => {
        expect(parent.filter.value.and).to.deep.include({
          'Account.RecordTypeId': { operator: '=', value: 'Sample Name 11' },
        });
      });

      it('groups on two levels', () => {
        expect(parent.groupBy).to.deep.equal(['OwnerId', 'CoFo_SIS__Type__c']);
        expect(parent.multiLevelGrouping).to.equal(true);
        expect(parent.collapseGroups).to.equal(true);
      });
    });

    describe('Managing Courses: parents filtered by their children', () => {
      it('writes a cross filter on the parent and the criteria on the child', async () => {
        const result = await convertFixture(loadFixture('managing-courses'));
        const [parent, child] = result.grids;

        expect(parent.filter.value).to.deep.equal({
          and: [
            {
              'with Course_Years': {
                operator: 'with',
                field: 'Summer_Program_Course__c',
                childSObject: 'Course_Year__c',
                value: { and: [{ Name: { operator: 'like', value: 'Sample Name 23' } }] },
              },
            },
          ],
        });
        expect(child.fullName).to.equal('GB_Managing_Courses_Course_Year');
        expect(child.filter.value).to.deep.equal({ and: [{ Name: { operator: 'like', value: 'Sample Name 23' } }] });
        expect(parent.sort).to.deep.equal([
          { fieldApiName: 'Summer_Program__c', order: 'asc' },
          { fieldApiName: 'Name', order: 'asc' },
        ]);
      });
    });

    describe('2 Participating Student Assignment: charts and a concatenated child', () => {
      let result: ConversionResult;

      before(async () => {
        result = await convertFixture(loadFixture('participating-student-assignment'));
      });

      it('converts donut and bar charts', () => {
        expect(
          result.grids[0].charts?.map((c) => [String(c.chartType), String(c.groupByField), String(c.aggregateOp)])
        ).to.deep.equal([
          ['doughnut', 'Summer_Program_Year__c', 'count'],
          ['bar', 'Trip_Beginning_Date__c', 'count'],
        ]);
      });

      it('migrates a concatenated child as a read-only grid', () => {
        const doc = grid(result, 'CoFo_SIS__Document__c');
        expect(doc).to.include({
          inlineUpdate: 'Disable',
          modalUpdate: 'Disable',
          inlineCreate: 'Disable',
          modalCreate: 'Disable',
          inlineDelete: 'Disable',
          massDelete: 'Disable',
          massUpdate: 'Disable',
          massClone: 'Disable',
        });
        expect(doc.label).to.equal('2 Participating Student Assignment - Related (CoFo_SIS__Document__cs)');
      });

      it('keeps names unique when the same object is a child twice', () => {
        expect(result.grids.map((g) => g.fullName)).to.deep.equal([
          'GB_2_Participating_Student_Assignment',
          'GB_2_Participating_Student_Assignment_CoFo_SIS_Document',
          'GB_2_Participating_Student_Assignment_Task',
        ]);
      });
    });

    describe('checks against the target org (§7.2)', () => {
      it("drops fields that don't exist and reports them", async () => {
        const file = loadFixture('managing-courses');
        const spec = schemaSpecFromFixture(file);
        spec.Summer_Program_Course__c.fields = spec.Summer_Program_Course__c.fields.filter(
          (f) => f.name !== 'Physical_Rigor__c'
        );

        const result = await migrateCommand(spec)['convertGridBuddy'](file);
        expect(result.grids[0].columns).to.not.include('Physical_Rigor__c');
        expect(issuesOf(result, 'dropped-field').map((i) => i.message)).to.deep.equal([
          "Summer_Program_Course__c.Physical_Rigor__c doesn't exist (GridBuddy column Summer_Program_Course__c:Physical_Rigor__c)",
        ]);
        // The colour rule on that column is left out too.
        expect(issuesOf(result, 'skipped').some((i) => i.message.includes('Physical Rigor Blank'))).to.equal(true);
      });

      it('leaves out a filter that uses an inactive picklist value', async () => {
        const file = loadFixture('hs-activities-by-contact');
        const result = await convertFixture(file, {
          Contact: [
            picklist(
              'CoFo_SIS__Status__c',
              ['Engaged', 'Partial Disengagement', 'No Contact Disengagement', 'Active'],
              ['Paused', 'Inactive']
            ),
          ],
        });

        const parent = result.grids[0];
        // Default filter uses "!= Inactive": left out, so the grid keeps an empty filter.
        expect(parent.filter.value).to.deep.equal({ and: [] });
        expect(parent.userFilters?.map((u) => u.name)).to.not.include('All Seniors');
        const skipped = issuesOf(result, 'skipped').map((i) => i.message);
        expect(skipped.some((m) => m.startsWith('"Default filter" criteria left out'))).to.equal(true);
        expect(skipped.some((m) => m.startsWith('User Filter "All Seniors" (admin filter) left out'))).to.equal(true);
      });

      it('fails when the parent object is missing', async () => {
        const file = loadFixture('managing-courses');
        let error: Error | undefined;
        try {
          await migrateCommand({ Account: { fields: [field('Name')] } })['convertGridBuddy'](file);
        } catch (e) {
          error = e as Error;
        }
        expect(error?.message).to.contain("Summer_Program_Course__c doesn't exist");
      });
    });

    describe('naming', () => {
      it('builds developer names with an optional version suffix (§2 #14)', () => {
        expect(migrateCommand()['developerName']('Deliverables-Deliveries')).to.equal('GB_Deliverables_Deliveries');
        expect(migrateCommand()['developerName']('Deliverables-Deliveries', 'v206')).to.equal(
          'GB_Deliverables_Deliveries_v206'
        );
        expect(migrateCommand()['developerName']('Accounts', 'GB-0123')).to.equal('GB_Accounts_GB_0123');
      });

      it('labels duplicates with their version', async () => {
        const file = { ...loadFixture('managing-courses'), versionSuffix: 'v60' };
        const result = await convertFixture(file);
        expect(result.grids.map((g) => [g.fullName, g.label])).to.deep.equal([
          ['GB_Managing_Courses_v60', 'Managing Courses v60'],
          ['GB_Managing_Courses_v60_Course_Year', 'Managing Courses v60 - Related'],
        ]);
        expect(result.grids[0].related[0].attributes.userGridApiName).to.equal('GB_Managing_Courses_v60_Course_Year');
      });
    });
  });

  describe('run', () => {
    const source = path.join(__dirname, 'fixtures', 'managing-courses.json');
    const courses = (): FakeConnection => fakeConnection(schemaSpecFromFixture(loadFixture('managing-courses')));

    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gb-migrate-'));
    after(() => fs.rmSync(root, { recursive: true, force: true }));

    /** A folder of one test. */
    const dir = (name: string): string => path.join(root, name);

    const resultOf = (ctx: { returned: unknown }): GridBuddyMigrateResult => ctx.returned as GridBuddyMigrateResult;

    test
      .stdout()
      .stderr()
      .org(GridBuddyMigrate, courses())
      .command(['gmpkg:gridbuddy:migrate', '--file', source, '--directory', dir('out')])
      .it('writes one file per User Grid and a report', async (ctx) => {
        const result = resultOf(ctx);
        const expected = await convertFixture(loadFixture('managing-courses'));

        expect(result).to.have.length(1);
        expect(result[0].source).to.equal(source);
        expect(result[0].grids).to.deep.equal(
          expected.grids.map((g) => path.join(dir('out'), g.objectApiName, `${g.fullName}.json`))
        );
        for (const [i, file] of result[0].grids.entries()) {
          expect(JSON.parse(fs.readFileSync(file, 'utf8'))).to.deep.equal(expected.grids[i]);
        }

        const report = fs.readFileSync(String(result[0].report), 'utf8');
        expect(report).to.contain('# GridBuddy migration report: Managing Courses');
        expect(ctx.stdout).to.match(/^Managing Courses: 2 User Grid\(s\), \d+ User Filter\(s\);/);
      });

    const input = dir('in');
    test
      .stdout()
      .stderr()
      .org(GridBuddyMigrate, courses())
      .do(() => {
        fs.mkdirSync(path.join(input, 'Summer_Program_Course__c'), { recursive: true });
        fs.copyFileSync(source, path.join(input, 'Summer_Program_Course__c', 'Managing Courses.json'));
        fs.writeFileSync(path.join(input, 'other.json'), '{"fullName":"Not_GridBuddy"}');
        fs.writeFileSync(path.join(input, 'notes.txt'), 'ignored');
      })
      .command(['gmpkg:gridbuddy:migrate', '--file', input, '--directory', dir('in-out')])
      .it('reads a directory recursively and skips files that are not GridBuddy exports', (ctx) => {
        expect(resultOf(ctx).map((r) => path.basename(r.source))).to.deep.equal(['Managing Courses.json']);
        expect(ctx.stderr).to.contain(
          `Warning: ${path.join(input, 'other.json')} is not a GridBuddy export file; skipped`
        );
      });

    test
      .stdout()
      .stderr()
      .org(GridBuddyMigrate, fakeConnection({ Account: { fields: [field('Name')] } }))
      .command(['gmpkg:gridbuddy:migrate', '--file', source, '--directory', dir('failed')])
      .catch('No grid was migrated')
      .it('reports a file it cannot convert and fails when nothing was migrated');

    test
      .stdout()
      .stderr()
      .org(GridBuddyMigrate, courses())
      .command(['gmpkg:gridbuddy:migrate', '--file', dir('missing.json'), '--directory', dir('missing')])
      .catch((error) => expect(error.message).to.contain("missing.json doesn't exist"))
      .it("fails when --file doesn't exist");
  });
});
