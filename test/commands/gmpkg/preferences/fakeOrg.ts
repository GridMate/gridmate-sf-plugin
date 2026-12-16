/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument, class-methods-use-this */
/* eslint-disable camelcase */
/* eslint-disable @typescript-eslint/no-explicit-any */
import * as fs from 'fs';
import * as path from 'path';

export type Row = { [field: string]: any };

const OBJECTS = {
  pref: 'gmpkg__xDataGrid_Preference__c',
  grid: 'gmpkg__xUser_Grid__c',
  kanban: 'gmpkg__xUser_Kanban__c',
  calendar: 'gmpkg__xUser_Calendar__c',
  user: 'User',
};

/** `field = null`, `field = 'x'` and `field IN ('x', 'y')` conditions joined by AND, case-insensitive keywords. */
function matches(row: Row, where: string): boolean {
  if (!where) return true;
  return where.split(/\s+AND\s+/i).every((condition) => {
    const isNull = /^(\w+) = null$/i.exec(condition);
    if (isNull) return row[isNull[1]] === null || row[isNull[1]] === undefined || row[isNull[1]] === '';

    const equals = /^(\w+) = '((?:[^'\\]|\\.)*)'$/.exec(condition);
    if (equals) return String(row[equals[1]] ?? '') === equals[2].replace(/\\(.)/g, '$1');

    const inList = /^(\w+) IN \((.*)\)$/i.exec(condition);
    if (inList) {
      const values = [...inList[2].matchAll(/'((?:[^'\\]|\\.)*)'/g)].map((m) => m[1].replace(/\\(.)/g, '$1'));
      return values.includes(String(row[inList[1]] ?? ''));
    }
    throw new Error(`Unsupported condition: ${condition}`);
  });
}

/**
 * An org holding User Grids, User Kanban Boards, User Calendars, users and gmpkg__xDataGrid_Preference__c records, answering the SOQL and DML the
 * preference and User Grid commands send.
 */
export class FakeOrg {
  public readonly queries: string[] = [];
  public prefs: Row[] = [];
  public grids: Row[] = [];
  public kanbans: Row[] = [];
  public calendars: Row[] = [];
  public users: Row[] = [
    { Id: '005000000000001AAA', Username: 'admin@source.org' },
    { Id: '005000000000002AAA', Username: 'jane@source.org' },
  ];
  public runningUserId = '005000000000001AAA';
  /** Results of custom SOQL (a --query flag), by query. */
  public custom: { [soql: string]: Row[] } = {};
  private nextId = 1;

  public constructor(private readonly prefix = 'a07') {}

  public newId(): string {
    return `${this.prefix}${String(this.nextId++).padStart(12, '0')}AAA`;
  }

  /** Adds a preference record; Id and owner (the running user) are filled in when missing. */
  public addPref(row: Row): Row {
    const record = { Id: this.newId(), OwnerId: this.runningUserId, ...row };
    this.prefs.push(record);
    return record;
  }

  public prefsOfType(type: string): Row[] {
    return this.prefs.filter((p) => p.gmpkg__xPeference_Type__c === type);
  }

  public query(soql: string): Promise<{ records: Row[] }> {
    this.queries.push(soql);
    if (this.custom[soql]) return Promise.resolve({ records: this.custom[soql] });

    const m = /^SELECT (.+?) FROM (\w+)(?: WHERE (.+?))?(?: ORDER BY .+)?$/is.exec(soql.replace(/\s+/g, ' ').trim());
    if (!m) return Promise.reject(new Error(`Unexpected: ${soql}`));
    const [, , object, where = ''] = m;

    const withOwner = (r: Row): Row => ({
      ...r,
      Owner: { Username: this.users.find((u) => u.Id === r.OwnerId)?.Username },
    });

    if (object === OBJECTS.user) return Promise.resolve({ records: this.users.filter((u) => matches(u, where)) });
    const table = this.table(object);
    if (!table) return Promise.reject(new Error(`Unexpected object: ${object}`));
    return Promise.resolve({ records: table.filter((r) => matches(r, where)).map(withOwner) });
  }

  public insert(type: string, input: Row | Row[]): Promise<any> {
    const rows = Array.isArray(input) ? input : [input];
    const results = rows.map((row) => {
      const { Owner, ...fields } = row;
      const ownerId = Owner ? this.users.find((u) => u.Username === Owner.Username)?.Id : undefined;
      if (Owner && !ownerId) return { success: false, errors: [{ message: `No user ${String(Owner.Username)}` }] };

      const record = { ...fields, Id: this.newId(), OwnerId: fields.OwnerId ?? ownerId ?? this.runningUserId };
      const table = this.table(type);
      if (!table) return { success: false, errors: [{ message: `Unexpected object ${type}` }] };
      table.push(record);
      return { success: true, id: record.Id };
    });
    return Promise.resolve(Array.isArray(input) ? results : results[0]);
  }

  public update(type: string, input: Row | Row[]): Promise<any> {
    const rows = Array.isArray(input) ? input : [input];
    const table = this.table(type) ?? [];
    const results = rows.map((row) => {
      const { Owner, ...fields } = row;
      const record = table.find((r) => r.Id === row.Id);
      if (!record) return { success: false, errors: [{ message: `No record ${String(row.Id)}` }] };
      const ownerId = Owner ? this.users.find((u) => u.Username === Owner.Username)?.Id : undefined;
      Object.assign(record, fields, ownerId ? { OwnerId: ownerId } : {});
      return { success: true, id: record.Id };
    });
    return Promise.resolve(Array.isArray(input) ? results : results[0]);
  }

  public table(object: string): Row[] | undefined {
    if (object === OBJECTS.pref) return this.prefs;
    if (object === OBJECTS.grid) return this.grids;
    if (object === OBJECTS.kanban) return this.kanbans;
    if (object === OBJECTS.calendar) return this.calendars;
    return undefined;
  }

  public identity(): Promise<{ user_id: string }> {
    return Promise.resolve({ user_id: this.runningUserId });
  }

  /** Every field exists: `usergrid export` selects the optional fields it finds. */
  public describe(): Promise<{ fields: Array<{ name: string }> }> {
    return Promise.resolve({
      fields: [
        'gmpkg__ReadOnly_Fields__c',
        'gmpkg__Charts__c',
        'gmpkg__Default_Mode__c',
        'gmpkg__InlineDelete__c',
        'gmpkg__Visible_Actions__c',
      ].map((name) => ({ name })),
    });
  }
}

/** The parsed JSON files under `dir`, by path relative to it. */
export function readTree(dir: string): { [file: string]: any } {
  const result: { [file: string]: any } = {};
  const walk = (current: string): void => {
    for (const entry of fs.readdirSync(current).sort()) {
      const full = path.join(current, entry);
      if (fs.statSync(full).isDirectory()) walk(full);
      else if (full.endsWith('.json')) result[path.relative(dir, full)] = JSON.parse(fs.readFileSync(full, 'utf8'));
    }
  };
  if (fs.existsSync(dir)) walk(dir);
  return result;
}

export const USER_FILTER = 'User Filter';
export const FILTER_LINK = 'Quick Filter Link';

/**
 * A source org: a global User filter, two Opportunity User Filters on a grid (one owned by Jane), a link to each with
 * one auto-refresh setting, a link to a deleted User Filter, and a Grid Preference that no export takes.
 */
export function sourceOrg(): FakeOrg {
  const org = new FakeOrg('a07');
  org.grids.push({ Id: 'a08000000000001AAA', gmpkg__Developer_Name__c: 'My_Pipeline', Name: 'My Pipeline' });

  org.addPref({
    Name: 'Souhail',
    gmpkg__xPeference_Type__c: USER_FILTER,
    gmpkg__xObject_Name__c: 'User',
    gmpkg__xDataGrid_Name__c: null,
    gmpkg__xPreference_Value__c: '{"and":[{"Name":{"operator":"=","value":"Souhail Slaoui"}}]}',
    gmpkg__xPreference_Description__c: null,
  });
  const nsw = org.addPref({
    Name: 'NSW',
    gmpkg__xPeference_Type__c: USER_FILTER,
    gmpkg__xObject_Name__c: 'Opportunity',
    gmpkg__xDataGrid_Name__c: 'My_Pipeline',
    gmpkg__xPreference_Value__c: '{"and":[{"State__c":{"operator":"=","value":"NSW"}}]}',
    gmpkg__xPreference_Description__c: 'New South Wales',
  });
  const open = org.addPref({
    Name: 'Open: mine',
    OwnerId: '005000000000002AAA',
    gmpkg__xPeference_Type__c: USER_FILTER,
    gmpkg__xObject_Name__c: 'Opportunity',
    gmpkg__xDataGrid_Name__c: 'My_Pipeline',
    gmpkg__xPreference_Value__c: '{"and":[{"IsClosed":{"operator":"=","value":false}}]}',
    gmpkg__xPreference_Description__c: null,
  });
  org.addPref({
    Name: 'NSW',
    gmpkg__xPeference_Type__c: FILTER_LINK,
    gmpkg__xObject_Name__c: 'Opportunity',
    gmpkg__xDataGrid_Name__c: 'My_Pipeline',
    gmpkg__xPreference_Value__c: '{"refreshDelay":"3"}',
    gmpkg__xPreference_Target__c: nsw.Id,
  });
  org.addPref({
    Name: 'Open: mine',
    gmpkg__xPeference_Type__c: FILTER_LINK,
    gmpkg__xObject_Name__c: 'Opportunity',
    gmpkg__xDataGrid_Name__c: 'My_Pipeline',
    gmpkg__xPreference_Value__c: null,
    gmpkg__xPreference_Target__c: open.Id,
  });
  org.addPref({
    Name: 'Gone',
    gmpkg__xPeference_Type__c: FILTER_LINK,
    gmpkg__xObject_Name__c: 'Opportunity',
    gmpkg__xDataGrid_Name__c: 'My_Pipeline',
    gmpkg__xPreference_Value__c: null,
    gmpkg__xPreference_Target__c: 'a07999999999999AAA',
  });
  org.addPref({
    Name: 'Grid Explorer Pref.',
    gmpkg__xPeference_Type__c: 'Grid Preference',
    gmpkg__xObject_Name__c: 'Opportunity',
    gmpkg__xDataGrid_Name__c: 'My_Pipeline',
    gmpkg__xPreference_Value__c: '{}',
  });
  return org;
}

/** An empty target org with the same users (Ids differ) and no grid. */
export function targetOrg(): FakeOrg {
  const org = new FakeOrg('b07');
  org.users = [
    { Id: '005T00000000001AAA', Username: 'admin@source.org' },
    { Id: '005T00000000002AAA', Username: 'jane@source.org' },
  ];
  org.runningUserId = '005T00000000001AAA';
  return org;
}
