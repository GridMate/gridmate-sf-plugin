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

  /** The source org, whose grid has User Filters and Filter Links. */
  const org = (): ReturnType<typeof sourceOrg> => {
    const source = sourceOrg();
    Object.assign(source.grids[0], {
      gmpkg__Object_Name__c: 'Opportunity',
      gmpkg__FilterType__c: 'Advanced',
      gmpkg__Filter__c: '{"and":[]}',
      OwnerId: '005000000000001AAA',
    });
    return source;
  };

  test
    .stdout()
    .stderr()
    .org(UserGridExport, org())
    .command(['gmpkg:usergrid:export', '--name', 'My_Pipeline', '--directory', path.join(root, 'name')])
    .it(
      'writes the grid to usergrids/, without its User Filters and Filter Links (they have their own commands)',
      () => {
        const files = readTree(path.join(root, 'name'));
        const file = path.join('usergrids', 'My_Pipeline.json');
        expect(Object.keys(files)).to.deep.equal([file]);
        expect(files[file]).to.include({ fullName: 'My_Pipeline', objectApiName: 'Opportunity' });
        expect(files[file]).to.not.have.property('userFilters');
      }
    );

  const two = org();
  two.grids.push({ ...two.grids[0], Id: 'a08000000000002AAA', gmpkg__Developer_Name__c: 'Other_Grid' });
  test
    .stdout()
    .stderr()
    .org(UserGridExport, two)
    .command(['gmpkg:usergrid:export', '--directory', path.join(root, 'all')])
    .it('exports every grid without --name or --query', () => {
      expect(Object.keys(readTree(path.join(root, 'all')))).to.deep.equal([
        path.join('usergrids', 'My_Pipeline.json'),
        path.join('usergrids', 'Other_Grid.json'),
      ]);
    });
});
