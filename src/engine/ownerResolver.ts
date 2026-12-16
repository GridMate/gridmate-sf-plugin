/* eslint-disable no-await-in-loop */
/** The owner of exported and imported records, by username: Ids differ between orgs. */
import { Record } from 'jsforce';

import { chunks, IN_CHUNK_SIZE, inList, OrgConnection, queryAll } from './soqlQueries';

/** The owner as an export file holds it. */
export type RecordOwner = { Id?: string; username?: string };

/** The owner of a queried record (`OwnerId` and `Owner.Username`). */
export function ownerOfRecord(record: Record): RecordOwner {
  return { Id: String(record.OwnerId), username: String((record.Owner as Record)?.Username ?? '') };
}

/**
 * Owner Ids by username. The owner is `--owner`, else the file's username; without either the record is owned by the
 * user running the import, as for User Grids.
 */
export class OwnerResolver {
  private readonly ids = new Map<string, string>();
  private runningUserId = '';

  public constructor(private readonly conn: OrgConnection, private readonly override?: string) {}

  public usernameOf(owner?: RecordOwner): string {
    return this.override || owner?.username || '';
  }

  /** Looks up the users of `owners` in one query per batch, and the running user. */
  public async load(owners: Array<RecordOwner | undefined>): Promise<void> {
    const usernames = [...new Set(owners.map((o) => this.usernameOf(o)).filter(Boolean))];
    for (const chunk of chunks(usernames, IN_CHUNK_SIZE)) {
      (await queryAll(this.conn, `SELECT Id, Username FROM User WHERE Username IN ${inList(chunk)}`)).forEach((u) =>
        this.ids.set(String(u.Username).toLowerCase(), String(u.Id))
      );
    }
    this.runningUserId = (await this.conn.identity()).user_id;
  }

  /** The owner Id; `undefined` when the record keeps the running user; throws when the username isn't in the org. */
  public idOf(owner?: RecordOwner): string | undefined {
    const username = this.usernameOf(owner);
    if (!username) return undefined;
    const id = this.ids.get(username.toLowerCase());
    if (!id) throw new Error(`owner ${username} doesn't exist in the org`);
    return id;
  }

  /** The Id of the user who will own the record. */
  public effectiveIdOf(owner?: RecordOwner): string {
    return this.idOf(owner) ?? this.runningUserId;
  }
}
