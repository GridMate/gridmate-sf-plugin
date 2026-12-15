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
    .command(['gmpkg:usergrid:export', '--name', 'My_Pipeline', '--directory', root])
    .it('exports the grid only: User Filters and Filter Links have their own commands', () => {
      const files = readTree(root);
      expect(Object.keys(files)).to.deep.equal(['My_Pipeline.json']);
      expect(files['My_Pipeline.json']).to.include({ fullName: 'My_Pipeline', objectApiName: 'Opportunity' });
      expect(files['My_Pipeline.json']).to.not.have.property('userFilters');
    });
});
