-- Choose how to sign in: passkey, password, a code by text, call or email.
-- Spec: docs/specs/2026-12-03-sign-in-methods-design.md

-- The login's own phone, for text/call codes. Only a number confirmed with a
-- code it received (phone_verified_at) is offered at sign-in.
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone_e164 text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone_verified_at timestamptz;

-- A passkey (WebAuthn credential) registered from My account.
CREATE TABLE IF NOT EXISTS user_passkeys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  credential_id text NOT NULL UNIQUE,
  public_key bytea NOT NULL,
  sign_count bigint NOT NULL DEFAULT 0,
  transports text[] NOT NULL DEFAULT '{}',
  label text NOT NULL,
  last_used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS user_passkeys_user_id ON user_passkeys (user_id);

-- A one-time sign-in code or passkey challenge. Kept in the database, not in
-- memory, so it survives a restart and works across API instances.
CREATE TABLE IF NOT EXISTS sign_in_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('email_code', 'sms_code', 'voice_code', 'phone_verify', 'passkey_auth', 'passkey_register')),
  -- sha256 of a code, or the raw WebAuthn challenge (useless without the private key).
  secret text NOT NULL,
  -- The number a phone_verify code was sent to.
  target text,
  attempts int NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sign_in_challenges_user ON sign_in_challenges (user_id, purpose, created_at DESC);
