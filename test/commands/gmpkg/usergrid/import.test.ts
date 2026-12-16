/* eslint-disable @typescript-eslint/no-unsafe-return */
/* eslint-disable camelcase */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { expect } from '@oclif/test';
import UserGridImport from '../../../../src/commands/gmpkg/usergrid/import';
import { FilterLinkFile } from '../../../../src/definitions/filterLink';
import { UserFilterFile } from '../../../../src/definitions/userFilter';
import { test } from '../gridbuddy/helpers';
import { targetOrg } from '../preferences/fakeOrg';

describe('gmpkg usergrid import', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gm-usergrid-import-'));
  after(() => fs.rmSync(root, { recursive: true, force: true }));

  const nsw: UserFilterFile = {
    name: 'NSW',
    objectApiName: 'Opportunity',
    gridName: 'My_Pipeline',
    description: '',
    value: { and: [{ State__c: { operator: '=', value: 'NSW' } }] },
  };
  const nswLink: FilterLinkFile = {
    name: 'NSW',
    objectApiName: 'Opportunity',
    gridName: 'My_Pipeline',
    value: null,
    userFilter: { name: 'NSW', objectApiName: 'Opportunity', gridName: 'My_Pipeline', value: nsw.value },
  };

  /** A migrated directory: one grid, with its User Filter and Filter Link. */
  const migrated = (name: string): string => {
    const dir = path.join(root, name);
    const write = (file: string, content: unknown): void => {
      fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      fs.writeFileSync(path.join(dir, file), JSON.stringify(content));
    };
    write(path.join('usergrids', 'My_Pipeline.json'), {
      fullName: 'My_Pipeline',
      label: 'My Pipeline',
      objectApiName: 'Opportunity',
      columns: ['Name'],
      filter: { type: 'Advanced', value: { and: [] } },
      sort: [],
      related: [],
    });
    write(path.join('userfilters', 'Opportunity.My_Pipeline.NSW.json'), nsw);
    write(path.join('filterlinks', 'Opportunity.My_Pipeline.NSW.json'), nswLink);
    return dir;
  };

  const imported = targetOrg();
  test
    .stdout()
    .stderr()
    .org(UserGridImport, imported)
    .command(['gmpkg:usergrid:import', '--directory', migrated('grids')])
    .it('imports the files of usergrids/ only', () => {
      expect(imported.grids.map((g) => g.gmpkg__Developer_Name__c)).to.deep.equal(['My_Pipeline']);
      expect(imported.prefs).to.have.length(0);
    });

  /** A folder exported before usergrids/ (flat files), then partly exported again. */
  const mixed = (): string => {
    const dir = path.join(root, 'mixed');
    const grid = (name: string, label: string): object => ({
      fullName: name,
      label,
      objectApiName: 'Opportunity',
      filter: { type: 'Advanced', value: { and: [] } },
      related: [],
    });
    fs.mkdirSync(path.join(dir, 'usergrids'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'usergrids', 'My_Pipeline.json'), JSON.stringify(grid('My_Pipeline', 'New')));
    fs.writeFileSync(path.join(dir, 'My_Pipeline.json'), JSON.stringify(grid('My_Pipeline', 'Old')));
    fs.writeFileSync(path.join(dir, 'Other_Grid.json'), JSON.stringify(grid('Other_Grid', 'Other')));
    return dir;
  };

  const fromMixed = targetOrg();
  test
    .stdout()
    .stderr()
    .org(UserGridImport, fromMixed)
    .command(['gmpkg:usergrid:import', '--directory', mixed()])
    .it('reads usergrids/ and the older flat files; a grid in both comes from usergrids/', (ctx) => {
      expect(fromMixed.grids.map((g) => [g.gmpkg__Developer_Name__c, g.Name])).to.have.deep.members([
        ['My_Pipeline', 'New'],
        ['Other_Grid', 'Other'],
      ]);
      expect(ctx.stderr).to.contain('User Grid My_Pipeline is also in');
    });
});
