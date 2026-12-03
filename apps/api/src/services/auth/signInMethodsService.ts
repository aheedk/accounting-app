import { createHash, randomInt, timingSafeEqual } from 'node:crypto';
import type { Kysely, Selectable, Transaction } from 'kysely';
import { sql } from 'kysely';
import { AUDIT, ERR, type schemas } from '@accounting/shared';

type SignInCodeChannel = schemas.SignInCodeChannel;
type SignInMethod = schemas.SignInMethod;
import type { DB, SignInChallengePurpose, UsersTable } from '../../db/types.js';
import { AuthError, BusinessRuleError } from '../../lib/errors.js';
import type { ServiceCtx } from '../../lib/ctx.js';
import { record as auditRecord } from '../audit/auditService.js';
import { sendEmail, signInCodeEmail } from '../notifications/emailService.js';
import { phoneCodesAvailable, sendTextCode, sendVoiceCode } from '../notifications/smsService.js';
import {
  assertMaySignIn, assertNotLocked, checkTwoStep, completeSignIn, findLoginByEmail, recordFailedSignIn,
  type LoginResult, type ReqMeta,
} from './authService.js';
import type { RefreshTokenType } from './tokenService.js';

// "Verify it's you": the person types their email first, then picks how to
// prove it — passkey, password, or a one-time code by text, call or email.
// Spec: docs/specs/2026-12-03-sign-in-methods-design.md

export const CODE_TTL_MINUTES = 10;
export const MAX_CODE_ATTEMPTS = 5;
/** A new code for the same login and channel waits this long after the last. */
export const RESEND_WAIT_SECONDS = 30;

const PURPOSE: Record<SignInCodeChannel, SignInChallengePurpose> = { email: 'email_code', sms: 'sms_code', voice: 'voice_code' };

export function hashCode(code: string): string {
  return createHash('sha256').update(code).digest('hex');
}
function sameHash(a: string, b: string): boolean {
  const x = Buffer.from(a, 'hex'); const y = Buffer.from(b, 'hex');
  return x.length === y.length && timingSafeEqual(x, y);
}
function newCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

/** K*****8@gmail.com — enough to recognise, not enough to learn the address. */
export function maskEmail(email: string): string {
  const [local = '', domain = ''] = email.split('@');
  if (local.length <= 2) return `${local[0] ?? ''}*****@${domain}`;
  return `${local[0]!.toUpperCase()}*****${local[local.length - 1]}@${domain}`;
}
/** (***) ***-**71 */
export function maskPhone(e164: string): string {
  return `(***) ***-**${e164.slice(-2)}`;
}

/** US numbers may be typed without +1; anything else must carry its country code. */
export function normalizePhone(input: string): string {
  const plus = input.trim().startsWith('+');
  const digits = input.replace(/\D/g, '');
  if (!plus && digits.length === 10) return `+1${digits}`;
  if (!plus && digits.length === 11 && digits.startsWith('1')) return `+${digits}`;
  if (plus && digits.length >= 8 && digits.length <= 15) return `+${digits}`;
  throw new BusinessRuleError(ERR.VALIDATION_FAILED, 'Enter a 10-digit US number, or a number starting with + and its country code.');
}

function loginCtx(user: { id: string; firm_id: string; role: ServiceCtx['effective_role'] }, meta: ReqMeta): ServiceCtx {
  return { user_id: user.id, firm_id: user.firm_id, business_id: null, effective_role: user.role, ...meta };
}

/**
 * The ways this email may sign in. An email with no login gets the same
 * password + email-code pair as a login with nothing else set up, so the
 * list alone does not say whether an account exists. (Passkey and phone
 * options do say so for a login that has them — the same trade QuickBooks
 * makes, for a much quicker sign-in.)
 */
export async function signInOptions(db: Kysely<DB>, email: string): Promise<{ methods: SignInMethod[] }> {
  const user = await findLoginByEmail(db, email);
  const methods: SignInMethod[] = [];
  if (user) {
    const passkey = await db.selectFrom('user_passkeys').select('id').where('user_id', '=', user.id).executeTakeFirst();
    if (passkey) methods.push({ kind: 'passkey' });
  }
  // QBO's order: passkey, email a code, password, then text/call.
  methods.push({ kind: 'email', hint: maskEmail(user?.email ?? email.trim()) });
  methods.push({ kind: 'password' });
  if (user?.phone_e164 && user.phone_verified_at && phoneCodesAvailable()) {
    methods.push({ kind: 'sms', hint: maskPhone(user.phone_e164) }, { kind: 'voice', hint: maskPhone(user.phone_e164) });
  }
  return { methods };
}

/**
 * Makes a fresh code for this login and channel and returns it raw (the
 * caller sends it). Any earlier unused code for the same channel stops working.
 * Returns null when one was sent too recently.
 */
export async function issueCode(
  trx: Transaction<DB> | Kysely<DB>, user_id: string, purpose: SignInChallengePurpose, target: string | null = null,
): Promise<string | null> {
  const recent = await trx.selectFrom('sign_in_challenges').select('id')
    .where('user_id', '=', user_id).where('purpose', '=', purpose).where('consumed_at', 'is', null)
    .where(sql<boolean>`created_at > now() - make_interval(secs => ${RESEND_WAIT_SECONDS})`)
    .executeTakeFirst();
  if (recent) return null;
  await trx.updateTable('sign_in_challenges').set({ consumed_at: sql`now()` })
    .where('user_id', '=', user_id).where('purpose', '=', purpose).where('consumed_at', 'is', null).execute();
  const code = newCode();
  await trx.insertInto('sign_in_challenges').values({
    user_id, purpose, secret: hashCode(code), target,
    expires_at: new Date(Date.now() + CODE_TTL_MINUTES * 60_000).toISOString(),
  }).execute();
  return code;
}

/**
 * Sends a sign-in code. Always answers the same way — sent, too soon, or no
 * such login — so the response does not reveal which emails have accounts.
 */
export async function sendSignInCode(db: Kysely<DB>, email: string, channel: SignInCodeChannel, meta: ReqMeta): Promise<void> {
  const user = await findLoginByEmail(db, email);
  if (!user || user.deactivated_at) return;
  if (user.locked_until && new Date(user.locked_until).getTime() > Date.now()) return;
  if (channel !== 'email' && (!user.phone_e164 || !user.phone_verified_at || !phoneCodesAvailable())) return;

  const code = await db.transaction().execute(async (trx) => {
    const c = await issueCode(trx, user.id, PURPOSE[channel]);
    if (c) {
      await auditRecord(trx, loginCtx(user, meta), {
        action: AUDIT.AUTH_SIGN_IN_CODE_SENT, entity_type: 'user', entity_id: user.id, before: null, after: { channel },
      });
    }
    return c;
  });
  if (!code) return;
  if (channel === 'email') await sendEmail(signInCodeEmail({ to: user.email, code }));
  else if (channel === 'sms') await sendTextCode(user.phone_e164!, code);
  else await sendVoiceCode(user.phone_e164!, code);
}

/**
 * Checks a code against the login's newest one for that purpose. A wrong code
 * counts against the code (five and it is spent). The code is NOT used up
 * here — the caller does that (useChallenge) once everything else has passed,
 * so a sign-in that stops to ask for the authenticator-app code can go on
 * with the same emailed code.
 */
async function matchCode(
  db: Kysely<DB>, user_id: string, purpose: SignInChallengePurpose, code: string,
): Promise<{ id: string; target: string | null } | 'wrong' | 'expired'> {
  const row = await db.selectFrom('sign_in_challenges').select(['id', 'secret', 'attempts', 'target'])
    .where('user_id', '=', user_id).where('purpose', '=', purpose)
    .where('consumed_at', 'is', null).where('expires_at', '>', sql<Date>`now()`)
    .orderBy('created_at', 'desc').executeTakeFirst();
  if (!row || row.attempts >= MAX_CODE_ATTEMPTS) return 'expired';
  if (!sameHash(row.secret, hashCode(code))) {
    await db.updateTable('sign_in_challenges').set(eb => ({ attempts: eb('attempts', '+', 1) })).where('id', '=', row.id).execute();
    return 'wrong';
  }
  return { id: row.id, target: row.target };
}

/** Uses a challenge up. One statement, so two requests with one code cannot both pass. */
export async function useChallenge(db: Kysely<DB> | Transaction<DB>, id: string): Promise<boolean> {
  const done = await db.updateTable('sign_in_challenges').set({ consumed_at: sql`now()` })
    .where('id', '=', id).where('consumed_at', 'is', null).returning('id').executeTakeFirst();
  return done !== undefined;
}

const EXPIRED = 'That code has expired or was used too many times. Send a new one.';
const WRONG = 'That code is not right. Check it and try again.';

export async function signInWithCode(
  db: Kysely<DB>,
  input: { email: string; channel: SignInCodeChannel; code: string; totp_code?: string | undefined },
  meta: ReqMeta,
  tokenType: RefreshTokenType = 'web',
): Promise<LoginResult> {
  const user = await findLoginByEmail(db, input.email);
  if (!user) throw new AuthError(ERR.INVALID_CREDENTIALS, WRONG);
  assertNotLocked(user);

  const match = await matchCode(db, user.id, PURPOSE[input.channel], input.code);
  if (match === 'expired') throw new AuthError(ERR.INVALID_CREDENTIALS, EXPIRED);
  if (match === 'wrong') {
    await recordFailedSignIn(db, user, meta, 'sign_in_code');
    throw new AuthError(ERR.INVALID_CREDENTIALS, WRONG);
  }

  // An emailed code proves the address, so it also confirms an unverified one.
  const emailProven = input.channel === 'email';
  assertMaySignIn(user, emailProven);
  // A code is one thing the person has; a login with the second step on still
  // asks for the authenticator app. A passkey is the only method that skips it.
  await checkTwoStep(db, user, input.totp_code, meta);

  if (!(await useChallenge(db, match.id))) throw new AuthError(ERR.INVALID_CREDENTIALS, EXPIRED);
  let signingIn: Selectable<UsersTable> = user;
  if (emailProven && !user.email_verified) {
    await db.updateTable('users').set({ email_verified: true }).where('id', '=', user.id).execute();
    signingIn = { ...user, email_verified: true };
  }
  return completeSignIn(db, signingIn, meta, tokenType, PURPOSE[input.channel] as 'email_code' | 'sms_code' | 'voice_code');
}

// ── The login's own phone, from My account ──────────────────────────────────

/** Sends a code to the number; it is saved once that code comes back (confirmPhone). */
export async function startPhoneChange(trx: Transaction<DB>, ctx: ServiceCtx, input: { phone: string }): Promise<{ hint: string }> {
  if (!phoneCodesAvailable()) {
    throw new BusinessRuleError(ERR.VALIDATION_FAILED, 'Text messages are not set up for this site yet. Ask a firm admin.');
  }
  const phone = normalizePhone(input.phone);
  const code = await issueCode(trx, ctx.user_id, 'phone_verify', phone);
  if (!code) throw new BusinessRuleError(ERR.RATE_LIMITED, `A code was just sent. Wait ${RESEND_WAIT_SECONDS} seconds and try again.`);
  await sendTextCode(phone, code);
  return { hint: maskPhone(phone) };
}

export async function confirmPhone(db: Kysely<DB>, ctx: ServiceCtx, input: { code: string }): Promise<{ phone: string }> {
  const match = await matchCode(db, ctx.user_id, 'phone_verify', input.code);
  if (match === 'expired') throw new BusinessRuleError(ERR.VALIDATION_FAILED, EXPIRED);
  if (match === 'wrong') throw new BusinessRuleError(ERR.VALIDATION_FAILED, WRONG);
  return db.transaction().execute(async (trx) => {
    if (!(await useChallenge(trx, match.id))) throw new BusinessRuleError(ERR.VALIDATION_FAILED, EXPIRED);
    const before = await trx.selectFrom('users').select(['phone_e164']).where('id', '=', ctx.user_id).executeTakeFirstOrThrow();
    await trx.updateTable('users').set({ phone_e164: match.target, phone_verified_at: sql`now()` })
      .where('id', '=', ctx.user_id).execute();
    await auditRecord(trx, ctx, {
      action: AUDIT.AUTH_PHONE_SET, entity_type: 'user', entity_id: ctx.user_id,
      before: { phone: before.phone_e164 ? maskPhone(before.phone_e164) : null }, after: { phone: maskPhone(match.target!) },
    });
    return { phone: maskPhone(match.target!) };
  });
}

export async function removePhone(trx: Transaction<DB>, ctx: ServiceCtx): Promise<void> {
  const before = await trx.selectFrom('users').select(['phone_e164']).where('id', '=', ctx.user_id).executeTakeFirstOrThrow();
  if (!before.phone_e164) return;
  await trx.updateTable('users').set({ phone_e164: null, phone_verified_at: null }).where('id', '=', ctx.user_id).execute();
  await auditRecord(trx, ctx, {
    action: AUDIT.AUTH_PHONE_REMOVE, entity_type: 'user', entity_id: ctx.user_id,
    before: { phone: maskPhone(before.phone_e164) }, after: null,
  });
}
