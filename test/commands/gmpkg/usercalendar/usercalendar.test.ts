/* eslint-disable @typescript-eslint/no-unsafe-member-access */
/* eslint-disable @typescript-eslint/no-unsafe-assignment */
/* eslint-disable camelcase */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { expect } from '@oclif/test';
import UserCalendarExport from '../../../../src/commands/gmpkg/usercalendar/export';
import UserCalendarImport from '../../../../src/commands/gmpkg/usercalendar/import';
import { ComponentFile } from '../../../../src/engine/fieldMapper';
import { test } from '../gridbuddy/helpers';
import { FakeOrg, readTree, Row, targetOrg } from '../preferences/fakeOrg';

const ACTIVITIES = [
  { objectApiName: 'Event', startField: 'StartDateTime', endField: 'EndDateTime', titleField: 'Subject' },
  { objectApiName: 'Task', startField: 'ActivityDate', titleField: 'Subject' },
];

const TEAM: Row = {
  Id: 'a0A000000000001AAA',
  Name: 'Team Calendar',
  OwnerId: '005000000000001AAA',
  CreatedDate: '2026-01-05T10:00:00.000+0000',
  CreatedById: '005000000000001AAA',
  LastModifiedDate: '2026-02-01T10:00:00.000+0000',
  LastModifiedById: '005000000000001AAA',
  gmpkg__Developer_Name__c: 'Team_Calendar',
  gmpkg__Comments__c: null,
  gmpkg__Custom_Icon__c: 'standard:event',
  gmpkg__Default_View__c: 'weekly',
  gmpkg__EndUser_Filter__c: 'Enable',
  gmpkg__Config__c: JSON.stringify(ACTIVITIES),
};

const TEAM_FILE: ComponentFile = {
  Id: 'a0A000000000001AAA',
  fullName: 'Team_Calendar',
  label: 'Team Calendar',
  description: null,
  createdDate: '2026-01-05T10:00:00.000+0000',
  createdById: '005000000000001AAA',
  lastModifiedDate: '2026-02-01T10:00:00.000+0000',
  lastModifiedById: '005000000000001AAA',
  owner: { Id: '005000000000001AAA', username: 'admin@source.org' },
  customIcon: 'standard:event',
  defaultView: 'weekly',
  enableUserFilter: 'Enable',
  activities: ACTIVITIES,
};

describe('gmpkg usercalendar', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gm-usercalendar-'));
  after(() => fs.rmSync(root, { recursive: true, force: true }));

  const source = new FakeOrg('a0A');
  source.calendars.push({ ...TEAM });

  test
    .stdout()
    .stderr()
    .org(UserCalendarExport, source)
    .command(['gmpkg:usercalendar:export', '-n', 'Team_Calendar', '-d', root])
    .it('writes one file per calendar, with the activities as a JSON array', () => {
      expect(readTree(root)).to.deep.equal({ [path.join('usercalendars', 'Team_Calendar.json')]: TEAM_FILE });
    });

  const target = targetOrg();
  test
    .stdout()
    .stderr()
    .org(UserCalendarImport, target)
    .command(['gmpkg:usercalendar:import', '-d', root, '--json'])
    .it('creates the calendar with the same fields, owned by the same username', (ctx) => {
      expect(JSON.parse(ctx.stdout).result).to.deep.equal({ created: 1, updated: 0, failed: 0, skipped: 0 });
      const [calendar] = target.calendars;
      const fields = Object.fromEntries(Object.entries(TEAM).filter(([k]) => k === 'Name' || k.startsWith('gmpkg__')));
      expect(calendar).to.deep.include(fields);
      expect(calendar.OwnerId).to.equal('005T00000000001AAA');
    });

  test
    .stdout()
    .stderr()
    .org(UserCalendarImport, target)
    .command(['gmpkg:usercalendar:import', '-f', path.join(root, 'usercalendars', 'Team_Calendar.json'), '--json'])
    .it('updates it on a second run, without duplicates', (ctx) => {
      expect(JSON.parse(ctx.stdout).result).to.deep.equal({ created: 0, updated: 1, failed: 0, skipped: 0 });
      expect(target.calendars).to.have.length(1);
    });
});
