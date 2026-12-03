# Sign-in methods — Design Spec

**Status:** Implemented 2026-12-03 (migration `0121`). Asked for: QuickBooks Online's sign-in, where
you enter your email first and then choose how to verify on a "Verify it's you" screen: use a passkey
(Touch ID / Windows Hello), enter a password, have a code texted, get a call with a code, have a
code emailed, or verify another way.

## Flow

1. **Email** (`LoginPage`, step `email`): email and **Remember me** (when unticked, the remembered
   email is forgotten), then `POST /auth/sign-in/options`.
2. **Verify it's you** (step `choose`) lists what `signInOptions` returns, in QuickBooks' order:
   - `passkey`: only if the login has one. A login without one never sees a dead-end option.
   - `email`, masked `K*****8@gmail.com`: always.
   - `password`: always.
   - `sms` and `voice`, masked `(***) ***-**71`: only with a confirmed phone and texting available.
   - "Verify identity a different way" is always last.
   The password screen also offers "Sign in with a passkey" under an OR divider when the login has one.
3. **Passkey:**
   - `POST /auth/sign-in/passkey/options`, then the browser's prompt (`startAuthentication`), then `POST /auth/sign-in/passkey/verify`.
   - The options list only that login's credentials when an email is given.
4. **Password:** the existing `POST /auth/login`, unchanged.
5. **Code:**
   - `POST /auth/sign-in/code {email, channel}` sends it.
   - `POST /auth/sign-in/code/verify` signs in.
   - The code screen has "Send a new code".
6. **Different way** (step `recover`): reset the password by email, or ask a firm admin. That is the
   same recovery that already exists. No new self-service recovery was built.

Every route that signs someone in answers the way `/auth/login` does: the refresh cookie for a
browser, the token in the body for `client: 'mobile'`. On the web, `AuthContext.adoptSignIn`
takes that answer as the session.

## Rules

- **Second step:**
  - A code counts as one factor. A login with the authenticator-app step on still has to enter that code after an emailed, texted or called code, the same as after a password.
  - A passkey counts as both factors (the device plus the fingerprint or PIN that unlocks it), so it skips the authenticator-app step.
  - While the person enters the app code, the sign-in code is checked but not used up, so it still works when they submit again.
- **Codes:**
  - 6 digits, stored as a sha256 hash in `sign_in_challenges`.
  - Each code lasts 10 minutes and allows 5 wrong tries.
  - Sending another code to the same login and channel stops the older one working.
  - A new code can't be sent within 30 seconds of the last one.
  - A wrong code also counts toward the login's own hold (`recordFailedSignIn`, the five-strike lock) and toward the per-address throttle.
- **Not revealing which emails have logins:**
  - `/auth/sign-in/code` always answers `{ok:true}`.
  - An unknown email gets the same `password` + `email` options as a login with nothing else set up.
  - A login with a passkey or a phone does reveal that it exists. That is the same trade QuickBooks makes, in exchange for showing the person their own options.
- **Email verification:** an emailed code proves the address, so it sets `email_verified` (the same as accepting an invitation does).
- **Text and call:**
  - Sent through Twilio's REST API using `fetch`, with no SDK (`notifications/smsService.ts`).
  - Without `TWILIO_ACCOUNT_SID`/`TWILIO_AUTH_TOKEN`/`TWILIO_FROM_NUMBER`, the code is logged to the API console outside production, the same way `emailService` handles a missing key.
  - In production without Twilio, the text and call options aren't offered and My account can't add a phone.
- **Passkeys:**
  - Built with `@simplewebauthn/server` and `@simplewebauthn/browser` 13.3.0. These are the only new dependencies: WebAuthn's attestation and signature checks are not something to write by hand.
  - They're tied to `WEBAUTHN_RP_ID`, which defaults to `APP_PUBLIC_URL`'s hostname. The expected origin is `APP_PUBLIC_URL`.
  - User verification is required. Credentials are discoverable (`residentKey: preferred`).
  - A login can have at most 10.

## My account

- **Passkeys card:**
  - Add: `POST /auth/passkeys/options`, then `startRegistration`, then `POST /auth/passkeys`.
  - List: each passkey shows its name and "Added Dec 3, 2026". "No passkeys registered" shows when there are none.
  - Remove: asks for confirmation first.
  - Names come from the operating system plus the transport the authenticator reports, e.g. "Mac - Touch ID", "Windows Hello", "Phone or tablet" (hybrid) or "Security key". A user agent doesn't give the model, so names never say "MacBook Pro".
- **Phone for sign-in codes:**
  - `POST /auth/phone` texts a code to the number.
  - `POST /auth/phone/confirm` saves the number only once that code comes back.
  - `DELETE /auth/phone` removes it.
  - A US number may be typed without +1.

All of these routes are under `/auth/` and are self-service, so like `/auth/password` they sit
outside `roleMatrix.test.ts` and `API_SEGMENT_AREA`. Audit actions: `auth.sign_in_code_sent`,
`auth.passkey_add`, `auth.passkey_remove`, `auth.phone_set`, `auth.phone_remove`. `auth.login` now
records `method`.

## Deviations from the passkey brief, and why

- **Endpoint names:** the brief asked for `/api/v1/auth/passkey/register/begin|complete` and `/login/begin|complete`. They are `/auth/passkeys/options` + `POST /auth/passkeys` (register) and `/auth/sign-in/passkey/options|verify` (sign in). This API has no `/api/v1` prefix, and the sign-in pair sits beside the other `/auth/sign-in/*` routes.
- **Where challenges are stored:** the brief suggested memory or Redis with a 5-minute expiry. They go in the `sign_in_challenges` table instead, also with a 5-minute expiry, and each is used once. That way they survive a restart and work across API instances, without needing new infrastructure.
- **Table columns:** `public_key` is `bytea` (the raw COSE key), not base64 text. The counter column is `sign_count`, and the name column is `label`.
- **`@simplewebauthn/types`:** not installed. Since v13 its types ship inside `@simplewebauthn/server` and `@simplewebauthn/browser`.

## Not built, and why

- **Self-service identity check** ("takes longer" at QuickBooks, which is a document/ID review): there is no ID-check provider here. A firm admin already does that job (reset the password, turn the second step off).
- **Passkey autofill on the email field** (conditional mediation): the explicit "Use passkey" button matches the screens we were copying. `autocomplete="username webauthn"` is already on the field, so autofill can be added later.
- **Email alerts for an added passkey or phone:** not asked for. The audit trail records both.
