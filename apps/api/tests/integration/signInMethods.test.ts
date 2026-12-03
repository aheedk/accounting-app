// Choosing how to sign in: the options list, one-time codes by email/text/call,
// the login's own phone, and the passkey checks that need no real authenticator.
// Spec: docs/specs/2026-12-03-sign-in-methods-design.md
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { sql } from 'kysely';
import { startTestDb, stopTestDb, truncateAll, type TestDb } from '../helpers/testDb.js';
import { makeFirm, makeUser } from '../helpers/factories.js';
import {
  signInOptions, issueCode, signInWithCode, confirmPhone, removePhone, maskEmail, normalizePhone, MAX_CODE_ATTEMPTS,
} from '../../src/services/auth/signInMethodsService.js';
import { authenticationOptions, signInWithPasskey } from '../../src/services/auth/passkeyService.js';
import { systemCtx } from '../../src/lib/ctx.js';

const reqMeta = { request_id: '00000000-0000-0000-0000-0000000000aa', ip_address: '127.0.0.1', user_agent: 'vitest' };

describe('sign-in methods', () => {
  let t: TestDb;
  let firmId: string;
  beforeAll(async () => { t = await startTestDb(); });
  afterAll(async () => { await stopTestDb(); });
  beforeEach(async () => { await truncateAll(t.db); firmId = (await makeFirm(t.db)).id; });

  async function withPhoneAndPasskey(userId: string) {
    await t.db.updateTable('users').set({ phone_e164: '+15555550171', phone_verified_at: sql`now()` }).where('id', '=', userId).execute();
    await t.db.insertInto('user_passkeys').values({
      user_id: userId, credential_id: 'cred-1', public_key: Buffer.from([1, 2, 3]), sign_count: 0, label: 'Chrome on Mac',
    }).execute();
  }

  describe('signInOptions', () => {
    it('gives an unknown email the same password + email pair as a bare login', async () => {
      await makeUser(t.db, firmId, { email: 'bare@x.com' });
      const unknown = await signInOptions(t.db, 'nobody@x.com');
      const bare = await signInOptions(t.db, 'bare@x.com');
      expect(unknown.methods.map(m => m.kind)).toEqual(['email', 'password']);
      expect(bare.methods.map(m => m.kind)).toEqual(['email', 'password']);
      expect(unknown.methods[0]).toEqual({ kind: 'email', hint: maskEmail('nobody@x.com') });
    });

    it('lists passkey, email, password, then text/call with the masked number, once set up', async () => {
      const user = await makeUser(t.db, firmId, { email: 'khanriham38@gmail.com' });
      await withPhoneAndPasskey(user.id);
      const { methods } = await signInOptions(t.db, 'KhanRiham38@gmail.com');
      expect(methods).toEqual([
        { kind: 'passkey' },
        { kind: 'email', hint: 'K*****8@gmail.com' },
        { kind: 'password' },
        { kind: 'sms', hint: '(***) ***-**71' },
        { kind: 'voice', hint: '(***) ***-**71' },
      ]);
    });
  });

  describe('signInWithCode', () => {
    it('signs in with an emailed code once, and confirms an unverified address', async () => {
      const user = await makeUser(t.db, firmId, { email: 'a@x.com' });
      await t.db.updateTable('users').set({ email_verified: false }).where('id', '=', user.id).execute();
      const code = (await issueCode(t.db, user.id, 'email_code'))!;

      const out = await signInWithCode(t.db, { email: 'a@x.com', channel: 'email', code }, reqMeta);
      expect(out.user.id).toBe(user.id);
      const after = await t.db.selectFrom('users').select('email_verified').where('id', '=', user.id).executeTakeFirstOrThrow();
      expect(after.email_verified).toBe(true);
      const audit = await t.db.selectFrom('audit_logs').select('after_state').where('action', '=', 'auth.login').executeTakeFirstOrThrow();
      expect(audit.after_state).toMatchObject({ method: 'email_code' });

      await expect(signInWithCode(t.db, { email: 'a@x.com', channel: 'email', code }, reqMeta))
        .rejects.toMatchObject({ message: expect.stringContaining('expired') as unknown });
    });

    it('does not accept a text code for the email channel', async () => {
      const user = await makeUser(t.db, firmId, { email: 'a@x.com' });
      const code = (await issueCode(t.db, user.id, 'sms_code'))!;
      await expect(signInWithCode(t.db, { email: 'a@x.com', channel: 'email', code }, reqMeta)).rejects.toThrow();
    });

    it('spends a code after too many wrong tries', async () => {
      const user = await makeUser(t.db, firmId, { email: 'a@x.com' });
      const code = (await issueCode(t.db, user.id, 'email_code'))!;
      const wrong = code === '000000' ? '111111' : '000000';
      for (let i = 0; i < MAX_CODE_ATTEMPTS - 1; i++) {
        await expect(signInWithCode(t.db, { email: 'a@x.com', channel: 'email', code: wrong }, reqMeta))
          .rejects.toMatchObject({ message: expect.stringContaining('not right') as unknown });
      }
      // The fifth wrong try holds the login itself (MAX_FAILED_LOGINS), so lift that to see the code is spent.
      await expect(signInWithCode(t.db, { email: 'a@x.com', channel: 'email', code: wrong }, reqMeta)).rejects.toThrow();
      await t.db.updateTable('users').set({ locked_until: null, failed_login_count: 0 }).where('id', '=', user.id).execute();
      await expect(signInWithCode(t.db, { email: 'a@x.com', channel: 'email', code }, reqMeta))
        .rejects.toMatchObject({ message: expect.stringContaining('expired') as unknown });
    });

    it('only the newest code works, and a second one waits out the resend gap', async () => {
      const user = await makeUser(t.db, firmId, { email: 'a@x.com' });
      const first = (await issueCode(t.db, user.id, 'email_code'))!;
      expect(await issueCode(t.db, user.id, 'email_code')).toBeNull();
      await t.db.updateTable('sign_in_challenges').set({ created_at: sql`now() - interval '1 minute'` }).execute();
      const second = (await issueCode(t.db, user.id, 'email_code'))!;
      if (first !== second) {
        await expect(signInWithCode(t.db, { email: 'a@x.com', channel: 'email', code: first }, reqMeta)).rejects.toThrow();
      }
      await t.db.updateTable('users').set({ locked_until: null, failed_login_count: 0 }).where('id', '=', user.id).execute();
      expect((await signInWithCode(t.db, { email: 'a@x.com', channel: 'email', code: second }, reqMeta)).user.id).toBe(user.id);
    });

    it('refuses a switched-off login even with the right code', async () => {
      const user = await makeUser(t.db, firmId, { email: 'a@x.com' });
      await t.db.updateTable('users').set({ deactivated_at: sql`now()` }).where('id', '=', user.id).execute();
      const code = (await issueCode(t.db, user.id, 'email_code'))!;
      await expect(signInWithCode(t.db, { email: 'a@x.com', channel: 'email', code }, reqMeta))
        .rejects.toMatchObject({ message: expect.stringContaining('switched off') as unknown });
    });
  });

  describe('the login\'s phone', () => {
    it('is saved only once the code sent to it comes back', async () => {
      const user = await makeUser(t.db, firmId, { email: 'a@x.com' });
      const ctx = systemCtx({ firm_id: firmId, user_id: user.id });
      const code = (await issueCode(t.db, user.id, 'phone_verify', normalizePhone('(555) 555-0171')))!;
      expect((await signInOptions(t.db, 'a@x.com')).methods.map(m => m.kind)).not.toContain('sms');

      expect(await confirmPhone(t.db, ctx, { code })).toEqual({ phone: '(***) ***-**71' });
      const row = await t.db.selectFrom('users').select(['phone_e164']).where('id', '=', user.id).executeTakeFirstOrThrow();
      expect(row.phone_e164).toBe('+15555550171');
      expect((await signInOptions(t.db, 'a@x.com')).methods.map(m => m.kind)).toContain('sms');

      await t.db.transaction().execute(trx => removePhone(trx, ctx));
      expect((await signInOptions(t.db, 'a@x.com')).methods.map(m => m.kind)).not.toContain('sms');
    });

    it('normalizes US numbers and refuses ones it cannot read', () => {
      expect(normalizePhone('555-555-0171')).toBe('+15555550171');
      expect(normalizePhone('+44 20 7946 0958')).toBe('+442079460958');
      expect(() => normalizePhone('12345')).toThrow();
    });
  });

  describe('passkeys', () => {
    it('offers only that login\'s passkeys when an email is given', async () => {
      const user = await makeUser(t.db, firmId, { email: 'a@x.com' });
      await withPhoneAndPasskey(user.id);
      const { options, challenge_id } = await authenticationOptions(t.db, { email: 'a@x.com' });
      expect(options.allowCredentials?.map(c => c.id)).toEqual(['cred-1']);
      expect(challenge_id).toMatch(/[0-9a-f-]{36}/);
      expect((await authenticationOptions(t.db, {})).options.allowCredentials ?? []).toEqual([]);
    });

    it('refuses an unknown passkey, and a challenge can be used once', async () => {
      const { challenge_id } = await authenticationOptions(t.db, {});
      await expect(signInWithPasskey(t.db, { challenge_id, response: { id: 'nope' } }, reqMeta))
        .rejects.toMatchObject({ message: expect.stringContaining('Passkey authentication failed') as unknown });
      await expect(signInWithPasskey(t.db, { challenge_id, response: { id: 'nope' } }, reqMeta))
        .rejects.toMatchObject({ message: expect.stringContaining('too long') as unknown });
    });
  });
});
