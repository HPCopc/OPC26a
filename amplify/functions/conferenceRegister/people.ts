/**
 * people.ts
 * Checks on a person's email (company domain, already registered) and
 * linking each person to a site account. Used by the form and admin actions.
 */

import {
  CognitoIdentityProviderClient, ListUsersCommand, AdminCreateUserCommand,
  type AttributeType,
} from '@aws-sdk/client-cognito-identity-provider';
import { isDisposableEmailDomain } from 'disposable-email-domains-js';
import type { AddressInput, PersonInput } from '../../shared/registration';
import { domainCandidates, isDefaultBlocked } from '../../shared/blockedEmailDomains';
import { T, db, type Av } from './db';

const USER_POOL_ID = process.env.COGNITO_USER_POOL_ID!;
const cognito = new CognitoIdentityProviderClient({});

// ── Email domain rules (same as sign-up) ─────────────────────────────────────

const EXTRA_BLOCKED = new Set(['tempmail.com', 'throwaway.email']);

export async function blockedDomain(email: string): Promise<string | null> {
  const domain = email.split('@')[1]?.toLowerCase() ?? '';
  if (!domain) return domain;
  if (EXTRA_BLOCKED.has(domain) || isDisposableEmailDomain(domain)) return domain;
  try {
    const hits = await Promise.all(domainCandidates(domain).map(d => db.get(T.blocked, { domain: d })));
    return hits.some(Boolean) ? domain : null;
  } catch (err) {
    console.error(`BLOCKLIST_LOOKUP_FAILED domain=${domain}`, err);
    return isDefaultBlocked(domain) ? domain : null;
  }
}

// ── Capacity and duplicates ──────────────────────────────────────────────────

export async function activeAttendeeCount(eventId: string): Promise<number> {
  let count = 0;
  let start: Record<string, Av> | undefined;
  do {
    const r = await db.query({
      TableName: T.attendee,
      IndexName: 'attendeesByEventId',
      KeyConditionExpression: 'eventId = :e',
      FilterExpression: '#s = :active',
      ExpressionAttributeNames: { '#s': 'status' },
      ExpressionAttributeValues: { ':e': eventId, ':active': 'active' },
      Select: 'COUNT',
      ExclusiveStartKey: start,
    });
    count += r.count;
    start = r.next;
  } while (start);
  return count;
}

/** The registration number an email is already actively registered under, if any. */
export async function existingRegistration(eventId: string, email: string): Promise<string | null> {
  const r = await db.query({
    TableName: T.attendee,
    IndexName: 'attendeesByEmail',
    KeyConditionExpression: 'email = :m',
    FilterExpression: 'eventId = :e AND #s = :active',
    ExpressionAttributeNames: { '#s': 'status' },
    ExpressionAttributeValues: { ':m': email, ':e': eventId, ':active': 'active' },
  });
  const hit = r.items[0] as { number?: string } | undefined;
  return hit ? hit.number ?? 'an earlier registration' : null;
}

// ── Accounts ─────────────────────────────────────────────────────────────────

const attr = (attrs: AttributeType[] | undefined, name: string) =>
  attrs?.find(a => a.Name === name)?.Value;

async function findUser(email: string) {
  const r = await cognito.send(new ListUsersCommand({
    UserPoolId: USER_POOL_ID, Filter: `email = "${email}"`, Limit: 1,
  }));
  const u = r.Users?.[0];
  return u ? { sub: attr(u.Attributes, 'sub') ?? null, username: u.Username ?? email, status: u.UserStatus } : null;
}

async function findUserSub(email: string): Promise<string | null> {
  return (await findUser(email))?.sub ?? null;
}

/**
 * An account made by an earlier registration whose invitation was never used
 * (it may be lost or expired): send a fresh one with a new temporary password.
 */
async function resendUnusedInvitation(email: string) {
  const u = await findUser(email);
  if (u?.status !== 'FORCE_CHANGE_PASSWORD') return;
  try {
    await cognito.send(new AdminCreateUserCommand({
      UserPoolId: USER_POOL_ID, Username: u.username,
      MessageAction: 'RESEND', DesiredDeliveryMediums: ['EMAIL'],
    }));
    console.log(`INVITATION_RESENT email=${email}`);
  } catch (err) {
    console.error(`INVITATION_RESEND_FAILED email=${email}`, err);
  }
}

/** The person's account (found or created) with the event added to their profile. */
export async function ensureAccount(p: PersonInput & Partial<AddressInput>, eventId: string): Promise<string | null> {
  const email = p.email.trim().toLowerCase();
  let sub = await findUserSub(email);
  let created = false;

  if (!sub) {
    try {
      const r = await cognito.send(new AdminCreateUserCommand({
        UserPoolId: USER_POOL_ID,
        Username: email,
        UserAttributes: [
          { Name: 'email', Value: email },
          { Name: 'email_verified', Value: 'true' },
          { Name: 'given_name', Value: p.firstName.trim() },
          { Name: 'family_name', Value: p.lastName.trim() },
          { Name: 'custom:companyName', Value: p.company.trim() },
        ],
        DesiredDeliveryMediums: ['EMAIL'],   // Cognito emails the invitation (see auth/resource.ts)
      }));
      sub = attr(r.User?.Attributes, 'sub') ?? null;
      created = true;
    } catch (err) {
      if ((err as { name?: string }).name === 'UsernameExistsException') sub = await findUserSub(email);
      else throw err;
    }
  }
  if (!sub) return null;
  if (!created) await resendUnusedInvitation(email);

  const now = new Date().toISOString();
  const existing = (await db.get(T.profile, { id: sub })) as { conferences?: string } | undefined;

  const marks: Record<string, string> = (() => {
    try { return JSON.parse(existing?.conferences ?? '{}') ?? {}; } catch { return {}; }
  })();
  if (marks[eventId] !== 'attended') marks[eventId] = 'registered';

  if (!existing) {
    // Same shape the post-confirmation trigger creates (id === userId === sub).
    await db.put(T.profile, {
        id: sub, userId: sub, __typename: 'UserProfile',
        email,
        givenName:   p.firstName.trim(),
        familyName:  p.lastName.trim(),
        phoneNumber: '',
        companyName: p.company.trim(),
        jobTitle:    p.jobTitle.trim(),
        addressLine1: p.address ?? '', city: p.city ?? '', state: p.state ?? '', zipCode: p.zip ?? '',
        country:     p.country.trim(),
        subscriptionType: 'free',
        profileCompleted: false,
        conferences: JSON.stringify(marks),
        createdAt: now, updatedAt: now,
    }, 'attribute_not_exists(id)').catch(async err => {
      // Created meanwhile by the sign-up trigger: just add the mark.
      if ((err as { name?: string }).name !== 'ConditionalCheckFailedException') throw err;
      await setMarks(sub!, marks, now);
    });
  } else {
    await setMarks(sub, marks, now);
  }
  if (created) console.log(`ACCOUNT_CREATED email=${email} event=${eventId}`);
  return sub;
}

function setMarks(sub: string, marks: Record<string, string>, now: string) {
  return db.update(T.profile, { id: sub }, 'SET conferences = :c, updatedAt = :u',
    { ':c': JSON.stringify(marks), ':u': now });
}

