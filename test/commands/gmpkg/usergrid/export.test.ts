/* eslint-disable camelcase */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { expect } from '@oclif/test';
import UserGridExport from '../../../../src/commands/gmpkg/usergrid/export';
import { test } from '../gridbuddy/helpers';
import { readTree, sourceOrg } from '../preferences/fakeOrg';

describe('gmpkg usergrid export', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gm-usergrid-export-'));
  after(() => fs.rmSync(root, { recursive: true, force: true }));

  const dir = (name: string): string => path.join(root, name);

  /** The source org, with its grid's settings. */
  const org = (): ReturnType<typeof sourceOrg> => {
    const source = sourceOrg();
    Object.assign(source.grids[0], {
      gmpkg__Object_Name__c: 'Opportunity',
      gmpkg__FilterType__c: 'Advanced',
      gmpkg__Filter__c: '{"and":[]}',
      OwnerId: '005000000000001AAA',
    });
    // A global User Filter of the grid's object: GridMate shows it on the grid.
    source.addPref({
      Name: 'Big deals',
      gmpkg__xPeference_Type__c: 'User Filter',
      gmpkg__xObject_Name__c: 'Opportunity',
      gmpkg__xDataGrid_Name__c: null,
      gmpkg__xPreference_Value__c: '{"and":[{"Amount":{"operator":">","value":100000}}]}',
    });
    return source;
  };

  test
    .stdout()
    .stderr()
    .org(UserGridExport, org())
    .command([
      'gmpkg:usergrid:export',
      '--name',
      'My_Pipeline',
      '--directory',
      dir('with-flags'),
      '--include-user-filters',
      '--include-filter-links',
    ])
    .it("exports the grid's User Filters, the global ones of its object, and its Filter Links", () => {
      const files = readTree(dir('with-flags'));
      expect(Object.keys(files).sort()).to.deep.equal(
        [
          'My_Pipeline.json',
          path.join('filterlinks', 'Opportunity', 'My_Pipeline', 'NSW.json'),
          path.join('filterlinks', 'Opportunity', 'My_Pipeline', 'Open_ mine.json'),
          path.join('userfilters', 'Opportunity', 'Big deals.json'),
          path.join('userfilters', 'Opportunity', 'My_Pipeline', 'NSW.json'),
          path.join('userfilters', 'Opportunity', 'My_Pipeline', 'Open_ mine.json'),
        ].sort()
      );
      expect(files['My_Pipeline.json']).to.not.have.property('userFilters');
    });

  test
    .stdout()
    .stderr()
    .org(UserGridExport, org())
    .command(['gmpkg:usergrid:export', '--name', 'My_Pipeline', '--directory', dir('without-flags')])
    .it('exports the grid only without the flags', () => {
      expect(Object.keys(readTree(dir('without-flags')))).to.deep.equal(['My_Pipeline.json']);
    });
});
