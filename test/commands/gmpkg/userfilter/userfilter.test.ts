/* eslint-disable @typescript-eslint/no-unsafe-return */
/* eslint-disable camelcase */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { expect } from '@oclif/test';
import UserFilterExport from '../../../../src/commands/gmpkg/userfilter/export';
import UserFilterImport from '../../../../src/commands/gmpkg/userfilter/import';
import { ImportSummary, UserFilterFile } from '../../../../src/common/preferences';
import { test } from '../gridbuddy/helpers';
import { FakeOrg, readTree, sourceOrg, targetOrg, USER_FILTER } from '../preferences/fakeOrg';

describe('gmpkg userfilter', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gm-userfilter-'));
  after(() => fs.rmSync(root, { recursive: true, force: true }));

  /** The --directory of one test. */
  const dir = (name: string): string => path.join(root, name);

  const nsw: UserFilterFile = {
    name: 'NSW',
    objectApiName: 'Opportunity',
    gridName: 'My_Pipeline',
    description: 'New South Wales',
    owner: { Id: '005000000000001AAA', username: 'admin@source.org' },
    value: { and: [{ State__c: { operator: '=', value: 'NSW' } }] },
  };

  /** Writes User Filter files under `<dir>/userfilters`, as an export would. */
  const writeFilters = (name: string, filters: Array<[string, UserFilterFile]>): string => {
    for (const [file, content] of filters) {
      const full = path.join(dir(name), 'userfilters', file);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, JSON.stringify(content));
    }
    return dir(name);
  };

  describe('export', () => {
    test
      .stdout()
      .stderr()
      .org(UserFilterExport, sourceOrg())
      .command(['gmpkg:userfilter:export', '--all', '--directory', dir('all')])
      .it('writes one file per User Filter: global ones in the object folder, the others in a grid folder', (ctx) => {
        expect(readTree(dir('all'))).to.deep.equal({
          [path.join('userfilters', 'Opportunity', 'My_Pipeline', 'NSW.json')]: nsw,
          [path.join('userfilters', 'Opportunity', 'My_Pipeline', 'Open_ mine.json')]: {
            name: 'Open: mine',
            objectApiName: 'Opportunity',
            gridName: 'My_Pipeline',
            description: '',
            owner: { Id: '005000000000002AAA', username: 'jane@source.org' },
            value: { and: [{ IsClosed: { operator: '=', value: false } }] },
          },
          [path.join('userfilters', 'User', 'Souhail.json')]: {
            name: 'Souhail',
            objectApiName: 'User',
            gridName: '',
            description: '',
            owner: { Id: '005000000000001AAA', username: 'admin@source.org' },
            value: { and: [{ Name: { operator: '=', value: 'Souhail Slaoui' } }] },
          },
        });
        expect(ctx.stdout).to.equal(`Exported 3 User Filter(s) to ${dir('all')}\n`);
      });

    test
      .stdout()
      .stderr()
      .org(UserFilterExport, sourceOrg())
      .command(['gmpkg:userfilter:export', '--object', 'User', '--directory', dir('object')])
      .it('exports the User Filters of one object', () => {
        expect(Object.keys(readTree(dir('object')))).to.deep.equal([path.join('userfilters', 'User', 'Souhail.json')]);
      });

    const queried = sourceOrg();
    const soql = "SELECT Id FROM gmpkg__xDataGrid_Preference__c WHERE gmpkg__xDataGrid_Name__c = 'My_Pipeline'";
    queried.custom[soql] = queried.prefs.filter((p) => p.gmpkg__xDataGrid_Name__c === 'My_Pipeline');
    test
      .stdout()
      .stderr()
      .org(UserFilterExport, queried)
      .command(['gmpkg:userfilter:export', '--query', soql, '--directory', dir('query')])
      .it('exports the User Filters a query returns, ignoring records of another type', () => {
        expect(Object.keys(readTree(dir('query')))).to.deep.equal([
          path.join('userfilters', 'Opportunity', 'My_Pipeline', 'NSW.json'),
          path.join('userfilters', 'Opportunity', 'My_Pipeline', 'Open_ mine.json'),
        ]);
      });

    const twins = sourceOrg();
    const { Id, ...nswRecord } = twins.prefsOfType(USER_FILTER)[1]; // eslint-disable-line @typescript-eslint/no-unused-vars
    twins.addPref({ ...nswRecord, gmpkg__xPreference_Value__c: '{"and":[]}' });
    test
      .stdout()
      .stderr()
      .org(UserFilterExport, twins)
      .command(['gmpkg:userfilter:export', '--object', 'Opportunity', '--directory', dir('twins')])
      .it('numbers User Filters that would share a file', () => {
        expect(
          Object.keys(readTree(path.join(dir('twins'), 'userfilters', 'Opportunity', 'My_Pipeline')))
        ).to.have.members(['NSW.json', 'NSW (2).json', 'Open_ mine.json']);
      });

    test
      .stdout()
      .stderr()
      .org(UserFilterExport, sourceOrg())
      .command(['gmpkg:userfilter:export', '--all', '--object', 'User', '--directory', dir('both')])
      .catch('Give exactly one of --query, --object and --all')
      .it('needs exactly one selection');
  });

  describe('import', () => {
    const summaryOf = (ctx: { returned: unknown }): ImportSummary => ctx.returned as ImportSummary;

    /** The records a full export of the source org gives, imported into an empty org. */
    const empty = targetOrg();
    test
      .stdout()
      .stderr()
      .org(UserFilterExport, sourceOrg())
      .command(['gmpkg:userfilter:export', '--all', '--directory', dir('round-trip')])
      .org(UserFilterImport, empty)
      .command(['gmpkg:userfilter:import', '--directory', dir('round-trip')])
      .it('creates the User Filters, with their owner, and warns about grids not in the org', (ctx) => {
        expect(summaryOf(ctx)).to.deep.equal({ created: 3, updated: 0, failed: 0, skipped: 0 });
        expect(
          empty.prefs.map(({ Id, ...rest }) => rest) // eslint-disable-line @typescript-eslint/no-unused-vars
        ).to.have.deep.members([
          {
            Name: 'NSW',
            OwnerId: '005T00000000001AAA',
            gmpkg__xPeference_Type__c: 'User Filter',
            gmpkg__xObject_Name__c: 'Opportunity',
            gmpkg__xDataGrid_Name__c: 'My_Pipeline',
            gmpkg__xPreference_Value__c: '{"and":[{"State__c":{"operator":"=","value":"NSW"}}]}',
            gmpkg__xPreference_Description__c: 'New South Wales',
          },
          {
            Name: 'Open: mine',
            OwnerId: '005T00000000002AAA',
            gmpkg__xPeference_Type__c: 'User Filter',
            gmpkg__xObject_Name__c: 'Opportunity',
            gmpkg__xDataGrid_Name__c: 'My_Pipeline',
            gmpkg__xPreference_Value__c: '{"and":[{"IsClosed":{"operator":"=","value":false}}]}',
            gmpkg__xPreference_Description__c: null,
          },
          {
            Name: 'Souhail',
            OwnerId: '005T00000000001AAA',
            gmpkg__xPeference_Type__c: 'User Filter',
            gmpkg__xObject_Name__c: 'User',
            gmpkg__xDataGrid_Name__c: null,
            gmpkg__xPreference_Value__c: '{"and":[{"Name":{"operator":"=","value":"Souhail Slaoui"}}]}',
            gmpkg__xPreference_Description__c: null,
          },
        ]);
        expect(ctx.stderr).to.contain(
          "Grid My_Pipeline doesn't exist in the org: its User Filters are imported anyway"
        );
        expect(ctx.stderr.match(/doesn't exist in the org/g)).to.have.length(1);
      });

    /** Same name, object, grid and value (key order and spacing aside): updated. Another value: a new User Filter. */
    const existing = targetOrg();
    existing.grids.push({ Id: 'b08000000000001AAA', gmpkg__Developer_Name__c: 'My_Pipeline' });
    const kept = existing.addPref({
      Name: 'NSW',
      gmpkg__xPeference_Type__c: USER_FILTER,
      gmpkg__xObject_Name__c: 'Opportunity',
      gmpkg__xDataGrid_Name__c: 'My_Pipeline',
      gmpkg__xPreference_Value__c: '{ "and": [ { "State__c": { "value": "NSW", "operator": "=" } } ] }',
      gmpkg__xPreference_Description__c: 'old',
    });
    test
      .stdout()
      .stderr()
      .org(UserFilterImport, existing)
      .do(() =>
        writeFilters('upsert', [
          ['NSW.json', nsw],
          ['NSW (2).json', { ...nsw, value: { and: [] } }],
        ])
      )
      .command(['gmpkg:userfilter:import', '--directory', dir('upsert')])
      .it('updates the User Filter with the same name, object, grid and value, and creates the others', (ctx) => {
        expect(summaryOf(ctx)).to.deep.equal({ created: 1, updated: 1, failed: 0, skipped: 0 });
        expect(existing.prefs).to.have.length(2);
        expect(kept.gmpkg__xPreference_Description__c).to.equal('New South Wales');
        expect(ctx.stderr).to.not.contain("doesn't exist");
      });

    const rerun = targetOrg();
    test
      .stdout()
      .stderr()
      .org(UserFilterImport, rerun)
      .do(() => writeFilters('rerun', [['NSW.json', nsw]]))
      .command(['gmpkg:userfilter:import', '--directory', dir('rerun')])
      .command(['gmpkg:userfilter:import', '--directory', path.join(dir('rerun'), 'userfilters')])
      .it('creates no duplicate when run again, and reads a folder of User Filter files too', () => {
        expect(rerun.prefs).to.have.length(1);
      });

    const owners = targetOrg();
    test
      .stdout()
      .stderr()
      .org(UserFilterImport, owners)
      .do(() =>
        writeFilters('owners', [
          ['NSW.json', { ...nsw, owner: { username: 'nobody@source.org' } }],
          ['None.json', { ...nsw, name: 'None', owner: undefined }],
        ])
      )
      .command(['gmpkg:userfilter:import', '--directory', dir('owners')])
      .it(
        "doesn't save a User Filter whose owner isn't in the org; without an owner, the running user owns it",
        (ctx) => {
          expect(summaryOf(ctx)).to.deep.equal({ created: 1, updated: 0, failed: 1, skipped: 0 });
          expect(owners.prefs.map((p) => [p.Name, p.OwnerId])).to.deep.equal([['None', '005T00000000001AAA']]);
          expect(ctx.stderr).to.contain(
            'User Filter "NSW" (Opportunity, grid My_Pipeline) not saved: owner nobody@source.org doesn\'t exist in the org'
          );
        }
      );

    const override = targetOrg();
    test
      .stdout()
      .stderr()
      .org(UserFilterImport, override)
      .do(() => writeFilters('override', [['NSW.json', { ...nsw, owner: { username: 'nobody@source.org' } }]]))
      .command(['gmpkg:userfilter:import', '--directory', dir('override'), '--owner', 'jane@source.org'])
      .it('gives every User Filter the --owner', () => {
        expect(override.prefs.map((p) => p.OwnerId)).to.deep.equal(['005T00000000002AAA']);
      });

    const invalid = targetOrg();
    test
      .stdout()
      .stderr()
      .org(UserFilterImport, invalid)
      .do(() => {
        writeFilters('invalid', [['NSW.json', nsw]]);
        fs.writeFileSync(path.join(dir('invalid'), 'userfilters', 'grid.json'), '{"fullName":"My_Pipeline"}');
      })
      .command(['gmpkg:userfilter:import', '--directory', dir('invalid')])
      .it('skips files that are not User Filters', (ctx) => {
        expect(summaryOf(ctx)).to.deep.equal({ created: 1, updated: 0, failed: 0, skipped: 1 });
        expect(ctx.stderr).to.contain(
          `${path.join(dir('invalid'), 'userfilters', 'grid.json')} is not a User Filter file`
        );
      });

    test
      .stdout()
      .stderr()
      .org(UserFilterImport, new FakeOrg())
      .command(['gmpkg:userfilter:import'])
      .catch('Missing --file or --directory')
      .it('needs a file or a directory');
  });
});
