/**
 * db.ts
 * Table names, a small DynamoDB wrapper and shared helpers for the
 * conferenceRegister function (public form, admin actions, reminders).
 */

import {
  DynamoDBClient, DeleteItemCommand, GetItemCommand, PutItemCommand, QueryCommand, ScanCommand,
  TransactWriteItemsCommand, UpdateItemCommand, type AttributeValue,
} from '@aws-sdk/client-dynamodb';

export const T = {
  event:     process.env.TABLE_CONFERENCE_EVENT!,
  reg:       process.env.TABLE_REGISTRATION!,
  attendee:  process.env.TABLE_ATTENDEE!,
  profile:   process.env.TABLE_USER_PROFILE!,
  blocked:   process.env.TABLE_BLOCKED_EMAIL_DOMAIN!,
};

const ddb = new DynamoDBClient({});

// ── Minimal DynamoDB value conversion ────────────────────────────────────────
// Our items hold only strings, numbers, booleans and null (undefined is left
// out). Written here rather than using @aws-sdk/lib-dynamodb, whose types
// clash with this project's pinned SDK versions.
export type Item = Record<string, unknown>;
export type Av = AttributeValue;

function toAv(v: unknown): Av | undefined {
  if (v === undefined) return undefined;
  if (v === null) return { NULL: true };
  if (typeof v === 'string') return { S: v };
  if (typeof v === 'number') return { N: String(v) };
  if (typeof v === 'boolean') return { BOOL: v };
  if (Array.isArray(v)) return { L: v.map(toAv).filter((x): x is Av => !!x) };
  if (typeof v === 'object') return { M: marshall(v as Item) };
  throw new Error(`Unsupported value type: ${typeof v}`);
}
function marshall(item: Item): Record<string, Av> {
  const out: Record<string, Av> = {};
  for (const [k, v] of Object.entries(item)) {
    const av = toAv(v);
    if (av) out[k] = av;
  }
  return out;
}
function fromAv(av: Av): unknown {
  if (av.S !== undefined) return av.S;
  if (av.N !== undefined) return Number(av.N);
  if (av.BOOL !== undefined) return av.BOOL;
  if (av.NULL) return null;
  if (av.L) return av.L.map(fromAv);
  if (av.M) return unmarshall(av.M);
  return undefined;
}
function unmarshall(m: Record<string, Av>): Item {
  const out: Item = {};
  for (const [k, v] of Object.entries(m)) out[k] = fromAv(v);
  return out;
}

type QueryArgs = {
  TableName: string; IndexName?: string; KeyConditionExpression: string;
  FilterExpression?: string; ExpressionAttributeNames?: Record<string, string>;
  ExpressionAttributeValues: Item; Select?: 'COUNT'; ExclusiveStartKey?: Record<string, Av>;
};

export const db = {
  async get(TableName: string, key: Item): Promise<Item | undefined> {
    const r = await ddb.send(new GetItemCommand({ TableName, Key: marshall(key) }));
    return r.Item ? unmarshall(r.Item) : undefined;
  },
  async put(TableName: string, item: Item, ConditionExpression?: string) {
    await ddb.send(new PutItemCommand({ TableName, Item: marshall(item), ConditionExpression }));
  },
  async delete(TableName: string, key: Item) {
    await ddb.send(new DeleteItemCommand({ TableName, Key: marshall(key) }));
  },
  async scan(TableName: string, ExclusiveStartKey?: Record<string, Av>) {
    const r = await ddb.send(new ScanCommand({ TableName, ExclusiveStartKey }));
    return { items: (r.Items ?? []).map(unmarshall), next: r.LastEvaluatedKey };
  },
  async query(a: QueryArgs) {
    const r = await ddb.send(new QueryCommand({ ...a, ExpressionAttributeValues: marshall(a.ExpressionAttributeValues) }));
    return { items: (r.Items ?? []).map(unmarshall), count: r.Count ?? 0, next: r.LastEvaluatedKey };
  },
  /** Every item of a query, following pages. */
  async queryAll(a: QueryArgs): Promise<Item[]> {
    const out: Item[] = [];
    let start: Record<string, Av> | undefined;
    do {
      const r = await db.query({ ...a, ExclusiveStartKey: start });
      out.push(...r.items);
      start = r.next;
    } while (start);
    return out;
  },
  async update(TableName: string, key: Item, UpdateExpression: string, values: Item, returnNew = false,
               names?: Record<string, string>) {
    const r = await ddb.send(new UpdateItemCommand({
      TableName, Key: marshall(key), UpdateExpression,
      ExpressionAttributeValues: marshall(values),
      ExpressionAttributeNames: names,
      ReturnValues: returnNew ? 'UPDATED_NEW' : undefined,
    }));
    return r.Attributes ? unmarshall(r.Attributes) : undefined;
  },
  /** Sets the given fields (undefined ones are skipped). */
  async set(TableName: string, key: Item, fields: Item) {
    const entries = Object.entries(fields).filter(([, v]) => v !== undefined);
    if (!entries.length) return;
    const names: Record<string, string> = {};
    const values: Item = {};
    const parts = entries.map(([k, v], i) => {
      names[`#f${i}`] = k;
      values[`:v${i}`] = v;
      return `#f${i} = :v${i}`;
    });
    await db.update(TableName, key, `SET ${parts.join(', ')}`, values, false, names);
  },
  async transactPut(puts: { TableName: string; Item: Item }[]) {
    await ddb.send(new TransactWriteItemsCommand({
      TransactItems: puts.map(p => ({
        Put: { TableName: p.TableName, Item: marshall(p.Item), ConditionExpression: 'attribute_not_exists(id)' },
      })),
    }));
  },
};

// The conference is in Houston: prices and due dates follow Central time.
export const localToday = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date());

/** The Central-time date of an ISO timestamp. */
export const localDate = (iso: string) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date(iso));

export type Identity = { sub?: string; username?: string; groups?: string[] | null; claims?: Record<string, unknown> } | null | undefined;

export function isAdmin(identity: Identity): boolean {
  const groups = identity?.groups ?? (identity?.claims?.['cognito:groups'] as string[] | undefined) ?? [];
  return Array.isArray(groups) && groups.includes('ADMINS');
}

export type EventItem = {
  eventId: string; name: string; startDate: string; endDate: string;
  venue?: string; city?: string; status?: string; capacity?: number | null;
  prices?: string; meals?: string; settings?: string;
};

export type RegistrationItem = {
  id: string; eventId: string; number: string; type: string; status?: string;
  contactFirstName?: string; contactLastName?: string; contactEmail?: string;
  contactCompany?: string; contactJobTitle?: string; contactCountry?: string; contactPhone?: string;
  contactAddress?: string; contactCity?: string; contactState?: string; contactZip?: string;
  sponsorLevel?: string; sponsorPriceCents?: number;
  contactUserId?: string;
  paymentMethod?: string; paymentStatus?: string; currency?: string;
  totalCents?: number; amountPaidCents?: number; refundedCents?: number;
  priceDate?: string; dueDate?: string; paidDate?: string; paymentReference?: string;
  payments?: string; remindersSent?: string;
  isTest?: boolean; notes?: string; history?: string;
  createdAt?: string;
};

/** A sponsorship: no attendees, and the office sends its invoice by hand. */
export const isSponsor = (r: RegistrationItem) => r.type === 'sponsor';

/** The contact's company address, one line per array item. */
export const addressLines = (r: RegistrationItem) => [
  r.contactAddress,
  [r.contactCity, [r.contactState, r.contactZip].filter(Boolean).join(' ')].filter(Boolean).join(', '),
  r.contactCountry,
].filter((x): x is string => !!x);

export type AttendeeItem = {
  id: string; registrationId: string; eventId: string; number?: string;
  firstName?: string; lastName?: string; email: string;
  company?: string; jobTitle?: string; country?: string; phone?: string;
  attendance?: string; badgeName?: string; meals?: string; dietary?: string; accessibility?: string;
  priceCents?: number; status?: string; replacedBy?: string; isContact?: boolean; userId?: string;
  checkedIn?: boolean; cancelledWithRegistration?: boolean;
};

export async function attendeesOf(registrationId: string): Promise<AttendeeItem[]> {
  return (await db.queryAll({
    TableName: T.attendee,
    IndexName: 'attendeesByRegistrationId',
    KeyConditionExpression: 'registrationId = :r',
    ExpressionAttributeValues: { ':r': registrationId },
  })) as AttendeeItem[];
}

export function parseList<X>(raw: unknown): X[] {
  if (typeof raw !== 'string') return [];
  try { const v = JSON.parse(raw); return Array.isArray(v) ? v : []; } catch { return []; }
}
