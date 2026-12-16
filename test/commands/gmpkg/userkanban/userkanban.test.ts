/* eslint-disable @typescript-eslint/no-unsafe-return */
/* eslint-disable @typescript-eslint/no-unsafe-member-access */
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument */
/* eslint-disable camelcase */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { expect } from '@oclif/test';
import UserKanbanExport from '../../../../src/commands/gmpkg/userkanban/export';
import UserKanbanImport from '../../../../src/commands/gmpkg/userkanban/import';
import UserGridImport from '../../../../src/commands/gmpkg/usergrid/import';
import { ImportSummary } from '../../../../src/engine/recordImporter';
import { ComponentFile } from '../../../../src/engine/fieldMapper';
import { test } from '../gridbuddy/helpers';
import { FakeOrg, readTree, Row, targetOrg } from '../preferences/fakeOrg';

/** A board as Salesforce stores it: JSON in long text fields, checkboxes, numbers. */
const PIPELINE: Row = {
  Id: 'a09000000000001AAA',
  Name: 'Opportunity Pipeline',
  OwnerId: '005000000000002AAA',
  CreatedDate: '2026-01-05T10:00:00.000+0000',
  CreatedById: '005000000000001AAA',
  LastModifiedDate: '2026-02-01T10:00:00.000+0000',
  LastModifiedById: '005000000000002AAA',
  gmpkg__Developer_Name__c: 'Opportunity_Pipeline',
  gmpkg__Object_Name__c: 'Opportunity',
  gmpkg__Comments__c: 'Sales pipeline',
  gmpkg__Custom_Icon__c: 'standard:opportunity',
  gmpkg__Density__c: 'compact',
  gmpkg__Show_Border__c: true,
  gmpkg__Title_Field__c: 'Name',
  gmpkg__Object_Fields__c: '[{"fieldName":"Amount"},{"fieldName":"CloseDate"}]',
  gmpkg__Popover_Fields__c: null,
  gmpkg__Popover_Columns__c: 1,
  gmpkg__Card_Coloring__c: '{"rules":[]}',
  gmpkg__Stage_Field__c: 'StageName',
  gmpkg__Stage_Values__c: '["Prospecting","Closed Won"]',
  gmpkg__Stage_States__c: '[{"value":"Closed Won","collapsed":true}]',
  gmpkg__Stage_Filter__c: null,
  gmpkg__Stage_Sort_Field__c: null,
  gmpkg__Stage_Sort_Order__c: 'asc',
  gmpkg__Stage_Row_Limit__c: 50,
  gmpkg__Filter__c: '{"and":[{"IsClosed":{"operator":"=","value":false}}]}',
  gmpkg__Search_Fields__c: '["Name","Account.Name"]',
  gmpkg__Sort__c: 'CloseDate',
  gmpkg__Order__c: 'desc',
  gmpkg__Row_Limit__c: 1000,
  gmpkg__Order_Field__c: null,
  gmpkg__GroupBy__c: 'OwnerId',
  gmpkg__Collapse_Groups__c: false,
  gmpkg__Aggregate__c: '[{"field":"Amount","function":"SUM"}]',
  gmpkg__Actions__c: '[]',
  gmpkg__Record_Actions__c: '[{"name":"Edit"}]',
  gmpkg__Actions_As_Buttons__c: false,
  gmpkg__Visible_Actions__c: 0,
  gmpkg__Create__c: true,
  gmpkg__Update__c: true,
  gmpkg__MassUpdate__c: false,
  gmpkg__Delete__c: false,
  gmpkg__MassDelete__c: false,
  gmpkg__Disable_User_Filter__c: false,
};

const PIPELINE_FILE: ComponentFile = {
  Id: 'a09000000000001AAA',
  fullName: 'Opportunity_Pipeline',
  label: 'Opportunity Pipeline',
  objectApiName: 'Opportunity',
  description: 'Sales pipeline',
  createdDate: '2026-01-05T10:00:00.000+0000',
  createdById: '005000000000001AAA',
  lastModifiedDate: '2026-02-01T10:00:00.000+0000',
  lastModifiedById: '005000000000002AAA',
  owner: { Id: '005000000000002AAA', username: 'jane@source.org' },
  customIcon: 'standard:opportunity',
  density: 'compact',
  showBorder: true,
  titleField: 'Name',
  cardFields: [{ fieldName: 'Amount' }, { fieldName: 'CloseDate' }],
  popoverFields: null,
  popoverColumns: 1,
  cardColoring: { rules: [] },
  stage: {
    field: 'StageName',
    values: ['Prospecting', 'Closed Won'],
    states: [{ value: 'Closed Won', collapsed: true }],
    filter: null,
    sortField: null,
    sortOrder: 'asc',
    rowLimit: 50,
  },
  filter: { and: [{ IsClosed: { operator: '=', value: false } }] },
  searchFields: ['Name', 'Account.Name'],
  sortField: 'CloseDate',
  sortOrder: 'desc',
  rowLimit: 1000,
  reorderField: null,
  groupBy: 'OwnerId',
  collapseGroups: false,
  aggregate: [{ field: 'Amount', function: 'SUM' }],
  actions: [],
  recordActions: [{ name: 'Edit' }],
  buttonActions: false,
  visibleActions: 0,
  enableCreate: true,
  enableUpdate: true,
  enableMassUpdate: false,
  enableDelete: false,
  enableMassDelete: false,
  disableUserFilter: false,
};

function sourceOrg(): FakeOrg {
  const org = new FakeOrg('a09');
  org.kanbans.push(
    { ...PIPELINE },
    {
      ...PIPELINE,
      Id: 'a09000000000002AAA',
      Name: 'Cases',
      OwnerId: '005000000000001AAA',
      gmpkg__Developer_Name__c: 'Cases_Board',
      gmpkg__Object_Name__c: 'Case',
    }
  );
  return org;
}

/** The fields an import saves, without the record's Id and owner. */
const fieldsOf = (row: Row): Row =>
  Object.fromEntries(Object.entries(row).filter(([k]) => k.startsWith('gmpkg__') || k === 'Name'));

describe('gmpkg userkanban', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gm-userkanban-'));
  after(() => fs.rmSync(root, { recursive: true, force: true }));

  const dir = (name: string): string => path.join(root, name);

  /** Writes board files under `<dir>/userkanbans`, as an export would. */
  const writeBoards = (name: string, boards: Array<[string, unknown]>): string => {
    for (const [file, content] of boards) {
      const full = path.join(dir(name), 'userkanbans', file);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, typeof content === 'string' ? content : JSON.stringify(content));
    }
    return dir(name);
  };

  describe('export', () => {
    test
      .stdout()
      .stderr()
      .org(UserKanbanExport, sourceOrg())
      .command(['gmpkg:userkanban:export', '--name', 'Opportunity_Pipeline', '--directory', dir('name')])
      .it('writes one file per board, in the User Grid format: JSON parsed, checkboxes as booleans', (ctx) => {
        const tree = readTree(dir('name'));
        const file = path.join('userkanbans', 'Opportunity_Pipeline.json');
        expect(tree).to.deep.equal({ [file]: PIPELINE_FILE });
        expect(Object.keys(tree[file]).slice(0, 10)).to.deep.equal(Object.keys(PIPELINE_FILE).slice(0, 10));
        expect(ctx.stdout).to.contain(`Exported 1 User Kanban Board(s) to ${path.join(dir('name'), 'userkanbans')}`);
      });

    const queried = sourceOrg();
    const soql = "SELECT Id FROM gmpkg__xUser_Kanban__c WHERE gmpkg__Object_Name__c = 'Case'";
    queried.custom[soql] = [{ Id: 'a09000000000002AAA' }];
    test
      .stdout()
      .stderr()
      .org(UserKanbanExport, queried)
      .command(['gmpkg:userkanban:export', '--query', soql, '--name', 'Nope,Opportunity_Pipeline', '-d', dir('query')])
      .it('exports the boards a query returns and the named ones, and warns about names not found', (ctx) => {
        expect(Object.keys(readTree(dir('query')))).to.deep.equal([
          path.join('userkanbans', 'Cases_Board.json'),
          path.join('userkanbans', 'Opportunity_Pipeline.json'),
        ]);
        expect(ctx.stderr).to.contain('User Kanban Board Nope not found');
      });

    test
      .stdout()
      .stderr()
      .org(UserKanbanExport, sourceOrg())
      .command(['gmpkg:userkanban:export', '--directory', dir('all')])
      .it('exports every board without --name or --query', () => {
        expect(Object.keys(readTree(dir('all')))).to.deep.equal([
          path.join('userkanbans', 'Cases_Board.json'),
          path.join('userkanbans', 'Opportunity_Pipeline.json'),
        ]);
      });
  });

  describe('import', () => {
    const exported = writeBoards('roundtrip', [
      ['Opportunity_Pipeline.json', PIPELINE_FILE],
      ['Cases_Board.json', { ...PIPELINE_FILE, Id: 'x', fullName: 'Cases_Board', label: 'Cases', owner: undefined }],
    ]);

    const target = targetOrg();
    test
      .stdout()
      .stderr()
      .org(UserKanbanImport, target)
      .command(['gmpkg:userkanban:import', '--directory', exported, '--json'])
      .it('creates the boards with the same fields, owned by the same username', (ctx) => {
        const summary = JSON.parse(ctx.stdout).result as ImportSummary;
        expect(summary).to.deep.equal({ created: 2, updated: 0, failed: 0, skipped: 0 });
        const pipeline = target.kanbans.find((k) => k.gmpkg__Developer_Name__c === 'Opportunity_Pipeline');
        expect(fieldsOf(pipeline)).to.deep.equal(fieldsOf(PIPELINE));
        expect(pipeline.OwnerId).to.equal('005T00000000002AAA');
        const cases = target.kanbans.find((k) => k.gmpkg__Developer_Name__c === 'Cases_Board');
        expect(cases.OwnerId).to.equal(target.runningUserId);
      });

    // A second run updates the same records.
    test
      .stdout()
      .stderr()
      .org(UserKanbanImport, target)
      .command(['gmpkg:userkanban:import', '--directory', exported, '--json'])
      .it('updates the boards on a second run, without duplicates', (ctx) => {
        expect(JSON.parse(ctx.stdout).result).to.deep.equal({ created: 0, updated: 2, failed: 0, skipped: 0 });
        expect(target.kanbans).to.have.length(2);
      });

    const owned = targetOrg();
    test
      .stdout()
      .stderr()
      .org(UserKanbanImport, owned)
      .command(['gmpkg:userkanban:import', '-d', exported, '--owner', 'admin@source.org', '--json'])
      .it('gives every board the --owner', () => {
        expect(owned.kanbans.map((k) => k.OwnerId)).to.deep.equal(['005T00000000001AAA', '005T00000000001AAA']);
      });

    const unknownOwner = targetOrg();
    test
      .stdout()
      .stderr()
      .org(UserKanbanImport, unknownOwner)
      .command([
        'gmpkg:userkanban:import',
        '-f',
        path.join(exported, 'userkanbans', 'Opportunity_Pipeline.json'),
        '-u',
        'ghost@acme.com',
        '--json',
      ])
      .it("doesn't save a board whose owner isn't in the org", (ctx) => {
        expect(JSON.parse(ctx.stdout).result).to.deep.equal({ created: 0, updated: 0, failed: 1, skipped: 0 });
        expect(JSON.parse(ctx.stdout).warnings.join('\n')).to.contain("owner ghost@acme.com doesn't exist in the org");
        expect(unknownOwner.kanbans).to.have.length(0);
      });

    const partial = targetOrg();
    partial.kanbans.push({
      ...PIPELINE,
      Id: 'b09000000000001AAA',
      OwnerId: '005T00000000001AAA',
      gmpkg__Comments__c: 'kept',
      gmpkg__GroupBy__c: 'cleared',
    });
    const partialDir = writeBoards('partial', [
      ['p.json', { fullName: 'Opportunity_Pipeline', label: 'Renamed', objectApiName: 'Opportunity', groupBy: null }],
    ]);
    test
      .stdout()
      .stderr()
      .org(UserKanbanImport, partial)
      .command(['gmpkg:userkanban:import', '-d', partialDir, '--json'])
      .it('leaves the fields a file leaves out, and clears those set to null', () => {
        const [board] = partial.kanbans;
        expect(board.Name).to.equal('Renamed');
        expect(board.gmpkg__Comments__c).to.equal('kept');
        expect(board.gmpkg__GroupBy__c).to.equal(null);
        expect(board.gmpkg__Show_Border__c).to.equal(true);
      });

    const invalid = targetOrg();
    const invalidDir = writeBoards('invalid', [
      ['a.json', PIPELINE_FILE],
      ['b.json', { ...PIPELINE_FILE, label: 'Copy' }],
      ['c.json', { fullName: 'No_Object', label: 'No object' }],
      ['d.json', 'not json'],
    ]);
    test
      .stdout()
      .stderr()
      .org(UserKanbanImport, invalid)
      .command(['gmpkg:userkanban:import', '-d', invalidDir, '--json'])
      .it('skips files that are not boards and a second file with the same Developer Name', (ctx) => {
        expect(JSON.parse(ctx.stdout).result).to.deep.equal({ created: 1, updated: 0, failed: 0, skipped: 3 });
        expect(invalid.kanbans.map((k) => k.Name)).to.deep.equal(['Opportunity Pipeline']);
        expect(JSON.parse(ctx.stdout).warnings.join('\n')).to.contain(
          'User Kanban Board Opportunity_Pipeline skipped: same User Kanban Board as another file'
        );
      });
  });

  describe('usergrid import', () => {
    const mixed = writeBoards('mixed', [['Opportunity_Pipeline.json', PIPELINE_FILE]]);
    fs.mkdirSync(path.join(mixed, 'usercalendars'), { recursive: true });
    fs.writeFileSync(path.join(mixed, 'usercalendars', 'Team.json'), JSON.stringify({ fullName: 'Team', label: 'T' }));
    fs.writeFileSync(
      path.join(mixed, 'My_Pipeline.json'),
      JSON.stringify({ fullName: 'My_Pipeline', label: 'My Pipeline', objectApiName: 'Opportunity', filter: {} })
    );

    const grids = targetOrg();
    test
      .stdout()
      .stderr()
      .org(UserGridImport, grids)
      .command(['gmpkg:usergrid:import', '--directory', mixed])
      .it("doesn't read User Kanban Board and User Calendar files as grids", () => {
        expect(grids.grids.map((g) => g.gmpkg__Developer_Name__c)).to.deep.equal(['My_Pipeline']);
        expect(grids.kanbans).to.have.length(0);
      });
  });
});
