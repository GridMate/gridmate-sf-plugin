/* eslint-disable camelcase */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { expect } from '@oclif/test';
import GridBuddyExport, { GridBuddyExportResult } from '../../../../src/commands/gmpkg/gridbuddy/export';
import { GridBuddyExportFile, JsonObject } from '../../../../src/commands/gmpkg/gridbuddy/migrate';
import { fakeOrg, loadFixture, settingsRecords, test } from './helpers';

describe('gmpkg gridbuddy export', () => {
  const courses = loadFixture('managing-courses');
  const activities = loadFixture('hs-activities-by-contact');

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gb-export-'));
  after(() => fs.rmSync(root, { recursive: true, force: true }));

  /** The --directory of one test. */
  const dir = (name: string): string => path.join(root, name);

  const filesOf = (ctx: { returned: unknown }): string[] => (ctx.returned as GridBuddyExportResult).files;

  const read = (file: string): GridBuddyExportFile => JSON.parse(fs.readFileSync(file, 'utf8')) as GridBuddyExportFile;

  /** A second definition record for the grid of `file`. */
  const copyOf = (file: GridBuddyExportFile, Id: string, Name: string, def: JsonObject): JsonObject => ({
    ...settingsRecords(file, def)[0],
    Id,
    Name,
  });

  const twoGrids = (): ReturnType<typeof fakeOrg> =>
    fakeOrg([...settingsRecords(courses), ...settingsRecords(activities)]);

  /** The fixture is an export file: rebuilding its org records and exporting them gives it back. */
  test
    .stdout()
    .stderr()
    .org(GridBuddyExport, twoGrids())
    .command(['gmpkg:gridbuddy:export', '--name', 'Managing Courses', '--directory', dir('by-name')])
    .it('exports a grid by name, in the format migrate reads', (ctx) => {
      const file = path.join(dir('by-name'), 'Summer_Program_Course__c', 'Managing Courses.json');
      expect(filesOf(ctx)).to.deep.equal([file]);
      expect(read(file)).to.deep.equal(courses);
      expect(ctx.stdout).to.equal(`Exported 1 GridBuddy grid(s) to ${dir('by-name')}\n`);
    });

  const everyGrid = fakeOrg(
    ['managing-courses', 'hs-activities-by-contact', 'update-contact-owner'].flatMap((f) =>
      settingsRecords(loadFixture(f))
    )
  );
  /** Definitions are read without a name filter; user records are then read for the grids found. */
  test
    .stdout()
    .stderr()
    .org(GridBuddyExport, everyGrid)
    .command(['gmpkg:gridbuddy:export', '--directory', dir('all')])
    .it('exports every grid when neither --name nor --query is given', (ctx) => {
      expect(
        filesOf(ctx)
          .map((f) => path.relative(dir('all'), f))
          .sort()
      ).to.deep.equal([
        path.join('Contact', 'HS Activities by Contact.json'),
        path.join('Contact', 'Update Contact Owner.json'),
        path.join('Summer_Program_Course__c', 'Managing Courses.json'),
      ]);
      expect(everyGrid.queries[0]).to.match(/GBLite__Default_Definition__c = true$/);
      expect(everyGrid.queries[1]).to.contain('GBLite__Default_Definition__c = false AND GBLite__Grid_Name__c IN (');
    });

  test
    .stdout()
    .stderr()
    .org(GridBuddyExport, twoGrids())
    .command(['gmpkg:gridbuddy:export', '--name', 'HS Activities by Contact', '--directory', dir('user-filters')])
    .it('only takes the saved filters of the exported grid', (ctx) => {
      const exported = read(filesOf(ctx)[0]);
      expect(exported.userFilters).to.have.length(activities.userFilters.length);
      expect(exported.userFilters).to.deep.equal(activities.userFilters);
    });

  const soql = "SELECT Id FROM GBLite__GridBuddySettings__c WHERE Name = 'GB-0565'";
  test
    .stdout()
    .stderr()
    .org(
      GridBuddyExport,
      fakeOrg([...settingsRecords(courses), ...settingsRecords(activities)], undefined, {
        [soql]: [{ Id: courses.Id }],
      })
    )
    .command(['gmpkg:gridbuddy:export', '--query', soql, '--directory', dir('query')])
    .it('resolves --query to grid names', (ctx) => {
      expect(filesOf(ctx).map((f) => path.basename(f))).to.deep.equal(['Managing Courses.json']);
    });

  describe('several default definitions with the same grid name', () => {
    const second = 'a0g000000000999AAA';

    test
      .stdout()
      .stderr()
      .org(
        GridBuddyExport,
        fakeOrg([...settingsRecords(courses), copyOf(courses, second, 'GB-9999', { Grid_Version: 61 })])
      )
      .command(['gmpkg:gridbuddy:export', '--name', 'Managing Courses', '--directory', dir('versions')])
      .it('exports only the highest version and reports the others', (ctx) => {
        expect(filesOf(ctx).map((f) => path.basename(f))).to.deep.equal(['Managing Courses.json']);
        const exported = read(filesOf(ctx)[0]);
        expect(exported.Id).to.equal(second);
        expect(exported.versionSuffix).to.equal(undefined);
        expect(exported.userFilters).to.deep.equal(courses.userFilters);
        expect(ctx.stderr).to.contain(
          '"Managing Courses" has 2 default definitions. Exported GB-9999 (v61), the highest version; skipped GB-0565 (v60).'
        );
      });

    /** The query selects GB-0565, the lower version. */
    test
      .stdout()
      .stderr()
      .org(
        GridBuddyExport,
        fakeOrg([...settingsRecords(courses), copyOf(courses, second, 'GB-9999', { Grid_Version: 61 })], undefined, {
          [soql]: [{ Id: courses.Id }],
        })
      )
      .command(['gmpkg:gridbuddy:export', '--query', soql, '--directory', dir('picked')])
      .it('exports the definition selected by --query', (ctx) => {
        expect(filesOf(ctx)).to.have.length(1);
        expect(read(filesOf(ctx)[0]).Id).to.equal(courses.Id);
        expect(ctx.stderr).to.contain('Exported GB-0565 (v60), selected by --query; skipped GB-9999 (v61).');
      });
  });

  describe('warnings', () => {
    test
      .stdout()
      .stderr()
      .org(GridBuddyExport, fakeOrg(settingsRecords(courses)))
      .command(['gmpkg:gridbuddy:export', '--name', 'Managing Courses, Unknown Grid', '--directory', dir('unknown')])
      .it('warns about grid names that have no definition', (ctx) => {
        expect(filesOf(ctx)).to.have.length(1);
        expect(ctx.stderr).to.contain('Warning: No GridBuddy grid named "Unknown Grid".');
      });

    test
      .stdout()
      .stderr()
      .org(GridBuddyExport, fakeOrg(settingsRecords(courses)))
      .command(['gmpkg:gridbuddy:export', '--name', 'Unknown Grid', '--directory', dir('nothing')])
      .it('writes nothing when no definition matches', (ctx) => {
        expect(filesOf(ctx)).to.deep.equal([]);
        expect(ctx.stderr).to.contain('Warning: No GridBuddy grid definition found.');
        expect(fs.existsSync(dir('nothing'))).to.equal(false);
      });

    test
      .stdout()
      .stderr()
      .org(GridBuddyExport, fakeOrg(settingsRecords(courses, { Parent_Object_Name: undefined })))
      .command(['gmpkg:gridbuddy:export', '--name', 'Managing Courses', '--directory', dir('no-parent')])
      .it('skips a definition without a parent object', (ctx) => {
        expect(filesOf(ctx)).to.deep.equal([]);
        expect(ctx.stderr).to.contain(
          'Warning: Skipped GB-0565 (Managing Courses): its definition has no Parent_Object_Name.'
        );
      });
  });

  describe('names', () => {
    const quoted = fakeOrg(settingsRecords({ ...courses, GBLite__Grid_Name__c: "Bob's Courses" }));
    test
      .stdout()
      .stderr()
      .org(GridBuddyExport, quoted)
      .command(['gmpkg:gridbuddy:export', '--name', "Bob's Courses", '--directory', dir('quote')])
      .it('escapes quotes in grid names in SOQL', (ctx) => {
        expect(quoted.queries.some((q) => q.includes("GBLite__Grid_Name__c IN ('Bob\\'s Courses')"))).to.equal(true);
        expect(filesOf(ctx).map((f) => path.basename(f))).to.deep.equal(["Bob's Courses.json"]);
      });

    test
      .stdout()
      .stderr()
      .org(GridBuddyExport, fakeOrg(settingsRecords({ ...courses, GBLite__Grid_Name__c: 'Courses: 2024/2025' })))
      .command(['gmpkg:gridbuddy:export', '--name', 'Courses: 2024/2025', '--directory', dir('unsafe')])
      .it('replaces characters that are not safe in file names', (ctx) => {
        expect(path.basename(filesOf(ctx)[0])).to.equal('Courses_ 2024_2025.json');
      });
  });

  describe('actions (Global Meta records)', () => {
    const print = { Id: 'a0X000000000001AAA', Name: 'Print', GBLite__Content__c: '{"label":"Print"}' };
    const unused = { Id: 'a0X000000000002AAA', Name: 'Unused', GBLite__Content__c: '{"label":"Unused"}' };
    const withActions = settingsRecords(courses, { actions: JSON.stringify([print.Id]) });

    test
      .stdout()
      .stderr()
      .org(GridBuddyExport, fakeOrg(withActions, [print, unused]))
      .command(['gmpkg:gridbuddy:export', '--name', 'Managing Courses', '--directory', dir('actions')])
      .it('adds the records the definition references, without their attributes', (ctx) => {
        expect(read(filesOf(ctx)[0]).globalMeta).to.deep.equal([print]);
      });

    const noGlobalMeta = fakeOrg(withActions);
    test
      .stdout()
      .stderr()
      .org(GridBuddyExport, noGlobalMeta)
      .command(['gmpkg:gridbuddy:export', '--name', 'Managing Courses', '--directory', dir('no-global-meta')])
      .it('exports without actions when the Global Meta object is not installed', (ctx) => {
        expect(read(filesOf(ctx)[0]).globalMeta).to.deep.equal([]);
        expect(noGlobalMeta.queries.some((q) => q.includes('GBLite__GB_Global_Meta__c'))).to.equal(false);
      });
  });
});
