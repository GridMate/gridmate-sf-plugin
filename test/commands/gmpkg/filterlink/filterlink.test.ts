/* eslint-disable @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-assignment */
/* eslint-disable camelcase */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { expect } from '@oclif/test';
import FilterLinkExport from '../../../../src/commands/gmpkg/filterlink/export';
import FilterLinkImport from '../../../../src/commands/gmpkg/filterlink/import';
import UserFilterExport from '../../../../src/commands/gmpkg/userfilter/export';
import UserFilterImport from '../../../../src/commands/gmpkg/userfilter/import';
import { ImportSummary } from '../../../../src/engine/recordImporter';
import { FilterLinkFile } from '../../../../src/definitions/filterLink';
import { test } from '../gridbuddy/helpers';
import { FILTER_LINK, readTree, sourceOrg, targetOrg, USER_FILTER } from '../preferences/fakeOrg';

describe('gmpkg filterlink', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gm-filterlink-'));
  after(() => fs.rmSync(root, { recursive: true, force: true }));

  /** The --directory of one test. */
  const dir = (name: string): string => path.join(root, name);

  const summaryOf = (ctx: { returned: unknown }): ImportSummary => ctx.returned as ImportSummary;

  const nswLink: FilterLinkFile = {
    name: 'NSW',
    objectApiName: 'Opportunity',
    gridName: 'My_Pipeline',
    owner: { Id: '005000000000001AAA', username: 'admin@source.org' },
    value: { refreshDelay: '3' },
    userFilter: {
      name: 'NSW',
      objectApiName: 'Opportunity',
      gridName: 'My_Pipeline',
      value: { and: [{ State__c: { operator: '=', value: 'NSW' } }] },
    },
  };

  /** Writes Filter Link files under `<dir>/filterlinks`, as an export would. */
  const writeLinks = (name: string, links: Array<[string, FilterLinkFile]>): string => {
    for (const [file, content] of links) {
      const full = path.join(dir(name), 'filterlinks', file);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, JSON.stringify(content));
    }
    return dir(name);
  };

  describe('export', () => {
    test
      .stdout()
      .stderr()
      .org(FilterLinkExport, sourceOrg())
      .command(['gmpkg:filterlink:export', '--directory', dir('all')])
      .it(
        'writes one file per link, naming its User Filter by key, and skips links to a deleted User Filter',
        (ctx) => {
          expect(readTree(dir('all'))).to.deep.equal({
            [path.join('filterlinks', 'Opportunity.My_Pipeline.NSW.json')]: nswLink,
            [path.join('filterlinks', 'Opportunity.My_Pipeline.Open_ mine.json')]: {
              name: 'Open: mine',
              objectApiName: 'Opportunity',
              gridName: 'My_Pipeline',
              owner: { Id: '005000000000001AAA', username: 'admin@source.org' },
              value: null,
              userFilter: {
                name: 'Open: mine',
                objectApiName: 'Opportunity',
                gridName: 'My_Pipeline',
                value: { and: [{ IsClosed: { operator: '=', value: false } }] },
              },
            },
          });
          expect(ctx.stderr).to.contain(
            'Filter Link "Gone" on grid My_Pipeline skipped: its User Filter (a07999999999999AAA) doesn\'t exist'
          );
          expect(ctx.stdout).to.equal(`Exported 2 Filter Link(s) to ${path.join(dir('all'), 'filterlinks')}\n`);
        }
      );

    test
      .stdout()
      .stderr()
      .org(FilterLinkExport, sourceOrg())
      .command(['gmpkg:filterlink:export', '--name', 'NSW', '--directory', dir('name')])
      .it('exports the links of --name', () => {
        expect(Object.keys(readTree(dir('name')))).to.deep.equal([
          path.join('filterlinks', 'Opportunity.My_Pipeline.NSW.json'),
        ]);
      });
  });

  describe('import', () => {
    /** User Filters first, then links: each link targets the new Id of its User Filter. */
    const target = targetOrg();
    test
      .stdout()
      .stderr()
      .org(UserFilterExport, sourceOrg())
      .command(['gmpkg:userfilter:export', '--directory', dir('round-trip')])
      .org(FilterLinkExport, sourceOrg())
      .command(['gmpkg:filterlink:export', '--directory', dir('round-trip')])
      .org(UserFilterImport, target)
      .command(['gmpkg:userfilter:import', '--directory', dir('round-trip')])
      .org(FilterLinkImport, target)
      .command(['gmpkg:filterlink:import', '--directory', dir('round-trip')])
      .it('links each imported link to the User Filter of the same key in the org', (ctx) => {
        expect(summaryOf(ctx)).to.deep.equal({ created: 2, updated: 0, failed: 0, skipped: 0 });
        const filterId = (name: string): string =>
          target.prefsOfType(USER_FILTER).find((p) => p.Name === name)?.Id as string;
        expect(
          target.prefsOfType(FILTER_LINK).map(({ Id, ...rest }) => rest) // eslint-disable-line @typescript-eslint/no-unused-vars
        ).to.have.deep.members([
          {
            Name: 'NSW',
            OwnerId: '005T00000000001AAA',
            gmpkg__xPeference_Type__c: 'Quick Filter Link',
            gmpkg__xObject_Name__c: 'Opportunity',
            gmpkg__xDataGrid_Name__c: 'My_Pipeline',
            gmpkg__xPreference_Target__c: filterId('NSW'),
            gmpkg__xPreference_Value__c: '{"refreshDelay":"3"}',
          },
          {
            Name: 'Open: mine',
            OwnerId: '005T00000000001AAA',
            gmpkg__xPeference_Type__c: 'Quick Filter Link',
            gmpkg__xObject_Name__c: 'Opportunity',
            gmpkg__xDataGrid_Name__c: 'My_Pipeline',
            gmpkg__xPreference_Target__c: filterId('Open: mine'),
            gmpkg__xPreference_Value__c: null,
          },
        ]);
        expect(ctx.stderr).to.contain(
          "Grid My_Pipeline doesn't exist in the org: its Filter Links are imported anyway"
        );
      });

    /** Same object, grid, User Filter and owner: the link is updated, even when its refresh setting changed. */
    const existing = targetOrg();
    const filter = existing.addPref({
      Name: 'NSW',
      gmpkg__xPeference_Type__c: USER_FILTER,
      gmpkg__xObject_Name__c: 'Opportunity',
      gmpkg__xDataGrid_Name__c: 'My_Pipeline',
      gmpkg__xPreference_Value__c: '{"and":[{"State__c":{"operator":"=","value":"NSW"}}]}',
    });
    const link = existing.addPref({
      Name: 'NSW',
      gmpkg__xPeference_Type__c: FILTER_LINK,
      gmpkg__xObject_Name__c: 'Opportunity',
      gmpkg__xDataGrid_Name__c: 'My_Pipeline',
      gmpkg__xPreference_Value__c: null,
      gmpkg__xPreference_Target__c: filter.Id,
    });
    test
      .stdout()
      .stderr()
      .org(FilterLinkImport, existing)
      .do(() =>
        writeLinks('upsert', [
          ['NSW.json', nswLink],
          ['NSW jane.json', { ...nswLink, owner: { username: 'jane@source.org' } }],
        ])
      )
      .command(['gmpkg:filterlink:import', '--directory', dir('upsert')])
      .command(['gmpkg:filterlink:import', '--directory', dir('upsert')])
      .it("updates the user's link to the same User Filter on the same grid; another user gets their own", () => {
        expect(existing.prefsOfType(FILTER_LINK)).to.have.length(2);
        expect(link.gmpkg__xPreference_Value__c).to.equal('{"refreshDelay":"3"}');
        expect(existing.prefsOfType(FILTER_LINK).map((p) => p.OwnerId)).to.have.members([
          '005T00000000001AAA',
          '005T00000000002AAA',
        ]);
      });

    const missing = targetOrg();
    test
      .stdout()
      .stderr()
      .org(FilterLinkImport, missing)
      .do(() => writeLinks('missing', [['NSW.json', nswLink]]))
      .command(['gmpkg:filterlink:import', '--file', path.join(dir('missing'), 'filterlinks', 'NSW.json')])
      .it("skips a link whose User Filter isn't in the org", (ctx) => {
        expect(summaryOf(ctx)).to.deep.equal({ created: 0, updated: 0, failed: 0, skipped: 1 });
        expect(missing.prefs).to.have.length(0);
        expect(ctx.stderr).to.contain(
          'Filter Link "NSW" (Opportunity, grid My_Pipeline) skipped: its User Filter "NSW" (Opportunity, grid ' +
            "My_Pipeline) isn't in the org"
        );
      });
  });
});
