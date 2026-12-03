import type { Kysely, Transaction } from 'kysely';
import { sql } from 'kysely';
import {
  generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse,
  type AuthenticationResponseJSON, type AuthenticatorTransportFuture, type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON, type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { AUDIT, ERR } from '@accounting/shared';
import type { DB } from '../../db/types.js';
import { config } from '../../config.js';
import { AuthError, BusinessRuleError, NotFoundError } from '../../lib/errors.js';
import type { ServiceCtx } from '../../lib/ctx.js';
import { record as auditRecord } from '../audit/auditService.js';
import { assertMaySignIn, assertNotLocked, completeSignIn, findLoginByEmail, type LoginResult, type ReqMeta } from './authService.js';
import { useChallenge } from './signInMethodsService.js';
import type { RefreshTokenType } from './tokenService.js';

// Passkeys (WebAuthn): Touch ID, Windows Hello, a phone or a security key.
// Added from My account; used from the sign-in page's "Use passkey".
// A passkey is two factors in one (the device, and the fingerprint/PIN that
// unlocks it), so it signs in without the authenticator-app code.
// Spec: docs/specs/2026-12-03-sign-in-methods-design.md

const CHALLENGE_TTL_MINUTES = 5;
const RP_NAME = 'Accmatica';
const MAX_PASSKEYS = 10;

const origin = (): string => new URL(config.APP_PUBLIC_URL).origin;
const rpID = (): string => config.WEBAUTHN_RP_ID ?? new URL(config.APP_PUBLIC_URL).hostname;

async function saveChallenge(
  trx: Kysely<DB> | Transaction<DB>, user_id: string | null, purpose: 'passkey_auth' | 'passkey_register', challenge: string,
): Promise<string> {
  const row = await trx.insertInto('sign_in_challenges').values({
    user_id, purpose, secret: challenge, expires_at: new Date(Date.now() + CHALLENGE_TTL_MINUTES * 60_000).toISOString(),
  }).returning('id').executeTakeFirstOrThrow();
  return row.id;
}

async function openChallenge(db: Kysely<DB> | Transaction<DB>, id: string, purpose: 'passkey_auth' | 'passkey_register') {
  return db.selectFrom('sign_in_challenges').select(['id', 'user_id', 'secret'])
    .where('id', '=', id).where('purpose', '=', purpose)
    .where('consumed_at', 'is', null).where('expires_at', '>', sql<Date>`now()`)
    .executeTakeFirst();
}

/**
 * A name for the passkey from the device and how it was made: "Mac - Touch ID",
 * "Windows Hello", "Security key". A user agent does not say the model, so no "MacBook Pro".
 */
export function deviceLabel(userAgent: string, transports: readonly string[] = []): string {
  const os = /iPhone/.test(userAgent) ? 'iPhone' : /iPad/.test(userAgent) ? 'iPad' : /Android/.test(userAgent) ? 'Android'
    : /Mac OS X|Macintosh/.test(userAgent) ? 'Mac' : /Windows/.test(userAgent) ? 'Windows' : /Linux/.test(userAgent) ? 'Linux' : null;
  const onThisDevice = transports.includes('internal');
  if (!onThisDevice) {
    if (transports.includes('hybrid')) return 'Phone or tablet';
    if (transports.some(t => t === 'usb' || t === 'nfc' || t === 'ble')) return 'Security key';
  }
  if (os === 'Mac') return 'Mac - Touch ID';
  if (os === 'iPhone' || os === 'iPad') return `${os} - Face ID or Touch ID`;
  if (os === 'Windows') return 'Windows Hello';
  if (os === 'Android') return 'Android - fingerprint or screen lock';
  return os ? `${os} passkey` : 'Passkey';
}

// ── Adding one, from My account ─────────────────────────────────────────────

export async function registrationOptions(
  trx: Transaction<DB>, ctx: ServiceCtx,
): Promise<{ challenge_id: string; options: PublicKeyCredentialCreationOptionsJSON }> {
  const user = await trx.selectFrom('users').select(['id', 'email', 'full_name']).where('id', '=', ctx.user_id).executeTakeFirstOrThrow();
  const existing = await trx.selectFrom('user_passkeys').select(['credential_id', 'transports']).where('user_id', '=', user.id).execute();
  if (existing.length >= MAX_PASSKEYS) {
    throw new BusinessRuleError(ERR.VALIDATION_FAILED, `A login can have ${MAX_PASSKEYS} passkeys. Remove one first.`);
  }
  const options = await generateRegistrationOptions({
    rpName: RP_NAME,
    rpID: rpID(),
    userName: user.email,
    userDisplayName: user.full_name,
    userID: new TextEncoder().encode(user.id),
    attestationType: 'none',
    excludeCredentials: existing.map(c => ({ id: c.credential_id, transports: c.transports as AuthenticatorTransportFuture[] })),
    // A discoverable credential, so "Use passkey" can also work with no email typed.
    authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' },
  });
  return { challenge_id: await saveChallenge(trx, user.id, 'passkey_register', options.challenge), options };
}

export async function registerPasskey(
  trx: Transaction<DB>, ctx: ServiceCtx, input: { challenge_id: string; response: Record<string, unknown>; label?: string | undefined },
): Promise<{ id: string; label: string }> {
  const challenge = await openChallenge(trx, input.challenge_id, 'passkey_register');
  if (!challenge || challenge.user_id !== ctx.user_id || !(await useChallenge(trx, challenge.id))) {
    throw new BusinessRuleError(ERR.VALIDATION_FAILED, 'That took too long. Try adding the passkey again.');
  }
  let verified;
  try {
    verified = await verifyRegistrationResponse({
      response: input.response as unknown as RegistrationResponseJSON,
      expectedChallenge: challenge.secret, expectedOrigin: origin(), expectedRPID: rpID(), requireUserVerification: true,
    });
  } catch (e: unknown) {
    throw new BusinessRuleError(ERR.VALIDATION_FAILED, `The passkey could not be checked: ${e instanceof Error ? e.message : 'unknown error'}`);
  }
  if (!verified.verified || !verified.registrationInfo) {
    throw new BusinessRuleError(ERR.VALIDATION_FAILED, 'The passkey could not be checked. Try again.');
  }
  const { credential } = verified.registrationInfo;
  const label = input.label ?? deviceLabel(ctx.user_agent, credential.transports ?? []);
  const row = await trx.insertInto('user_passkeys').values({
    user_id: ctx.user_id, credential_id: credential.id, public_key: Buffer.from(credential.publicKey),
    sign_count: credential.counter, transports: credential.transports ?? [], label,
  }).returning('id').executeTakeFirstOrThrow();
  await auditRecord(trx, ctx, {
    action: AUDIT.AUTH_PASSKEY_ADD, entity_type: 'user', entity_id: ctx.user_id, before: null, after: { passkey_id: row.id, label },
  });
  return { id: row.id, label };
}

export async function listPasskeys(db: Kysely<DB>, user_id: string) {
  return db.selectFrom('user_passkeys').select(['id', 'label', 'created_at', 'last_used_at'])
    .where('user_id', '=', user_id).orderBy('created_at').execute();
}

export async function removePasskey(trx: Transaction<DB>, ctx: ServiceCtx, id: string): Promise<void> {
  const row = await trx.deleteFrom('user_passkeys').where('id', '=', id).where('user_id', '=', ctx.user_id)
    .returning(['id', 'label']).executeTakeFirst();
  if (!row) throw new NotFoundError('passkey', id);
  await auditRecord(trx, ctx, {
    action: AUDIT.AUTH_PASSKEY_REMOVE, entity_type: 'user', entity_id: ctx.user_id, before: { passkey_id: row.id, label: row.label }, after: null,
  });
}

// ── Signing in with one ─────────────────────────────────────────────────────

/** With an email, the browser is told which of that login's passkeys to offer; without, it offers any it holds for this site. */
export async function authenticationOptions(
  db: Kysely<DB>, input: { email?: string | undefined },
): Promise<{ challenge_id: string; options: PublicKeyCredentialRequestOptionsJSON }> {
  const user = input.email ? await findLoginByEmail(db, input.email) : undefined;
  const creds = user
    ? await db.selectFrom('user_passkeys').select(['credential_id', 'transports']).where('user_id', '=', user.id).execute()
    : [];
  const options = await generateAuthenticationOptions({
    rpID: rpID(),
    userVerification: 'required',
    allowCredentials: creds.map(c => ({ id: c.credential_id, transports: c.transports as AuthenticatorTransportFuture[] })),
  });
  return { challenge_id: await saveChallenge(db, null, 'passkey_auth', options.challenge), options };
}

const NOT_RECOGNISED = 'Passkey authentication failed. Please try again or use another sign-in method.';

export async function signInWithPasskey(
  db: Kysely<DB>, input: { challenge_id: string; response: Record<string, unknown> }, meta: ReqMeta, tokenType: RefreshTokenType = 'web',
): Promise<LoginResult> {
  const challenge = await openChallenge(db, input.challenge_id, 'passkey_auth');
  if (!challenge || !(await useChallenge(db, challenge.id))) {
    throw new AuthError(ERR.INVALID_CREDENTIALS, 'That took too long. Try the passkey again.');
  }
  const response = input.response as unknown as AuthenticationResponseJSON;
  const passkey = typeof response.id === 'string'
    ? await db.selectFrom('user_passkeys').selectAll().where('credential_id', '=', response.id).executeTakeFirst()
    : undefined;
  if (!passkey) throw new AuthError(ERR.INVALID_CREDENTIALS, NOT_RECOGNISED);

  const user = await db.selectFrom('users').selectAll().where('id', '=', passkey.user_id).where('deleted_at', 'is', null).executeTakeFirst();
  if (!user) throw new AuthError(ERR.INVALID_CREDENTIALS, NOT_RECOGNISED);
  assertNotLocked(user);

  let verified;
  try {
    verified = await verifyAuthenticationResponse({
      response, expectedChallenge: challenge.secret, expectedOrigin: origin(), expectedRPID: rpID(), requireUserVerification: true,
      credential: {
        id: passkey.credential_id, publicKey: new Uint8Array(passkey.public_key), counter: Number(passkey.sign_count),
        transports: passkey.transports as AuthenticatorTransportFuture[],
      },
    });
  } catch {
    throw new AuthError(ERR.INVALID_CREDENTIALS, NOT_RECOGNISED);
  }
  if (!verified.verified) throw new AuthError(ERR.INVALID_CREDENTIALS, NOT_RECOGNISED);

  assertMaySignIn(user);
  await db.updateTable('user_passkeys')
    .set({ sign_count: verified.authenticationInfo.newCounter, last_used_at: sql`now()` })
    .where('id', '=', passkey.id).execute();
  return completeSignIn(db, user, meta, tokenType, 'passkey');
}
