import 'dotenv/config';
import { z } from 'zod';

const schema = z.object({
  DATABASE_URL: z.string().url(),
  API_PORT: z.coerce.number().int().positive().default(4000),
  JWT_ACCESS_SECRET: z.string().min(16),
  JWT_REFRESH_SECRET: z.string().min(16),
  JWT_ACCESS_TTL_MINUTES: z.coerce.number().int().positive().default(15),
  // A browser session's length is not a setting: the firm's idle sign-out and a
  // 12-hour limit decide it (services/auth/authService.ts). A JWT_REFRESH_TTL_DAYS
  // still set on a host is ignored.
  // The mobile app's sessions: renewed while it is used, ended after this many
  // days without it. Shorter than the web's old 180, since a lost/stolen phone
  // is a more common threat model than a lost browser session.
  JWT_MOBILE_REFRESH_TTL_DAYS: z.coerce.number().int().positive().default(30),
  CORS_ALLOWED_ORIGINS: z.string().default('http://localhost:5173'),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  // Invitation and password-reset links point here (.../accept-invitation,
  // .../reset-password). The web app's own origin, not the API's.
  APP_PUBLIC_URL: z.string().url().default('http://localhost:5173'),
  // Without this, invitation/reset emails are logged instead of sent — see
  // services/notifications/emailService.ts. Get a key at resend.com/api-keys
  // (free: 100/day). EMAIL_FROM must be on a domain verified there. The default,
  // onboarding@resend.dev, needs no verification but Resend delivers it only to
  // the Resend account's own address and refuses everyone else (403).
  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().default('Accmatica <onboarding@resend.dev>'),
  // Social sign-in (account linking, not self-registration — see
  // services/auth/socialAuthService.ts). Without a provider's client id/secret
  // set, that provider's "Sign in with ..." button is simply not offered.
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  GOOGLE_CALLBACK_URL: z.string().optional(),
  MICROSOFT_CLIENT_ID: z.string().optional(),
  MICROSOFT_CLIENT_SECRET: z.string().optional(),
  MICROSOFT_CALLBACK_URL: z.string().optional(),
  // 'common' accepts both personal Microsoft accounts and work/school (Azure AD) ones.
  MICROSOFT_TENANT_ID: z.string().default('common'),
  // Text and call sign-in codes (services/notifications/smsService.ts). Without
  // all three, a code is logged instead of sent outside production, and the
  // text/call options are not offered in production.
  TWILIO_ACCOUNT_SID: z.string().optional(),
  TWILIO_AUTH_TOKEN: z.string().optional(),
  TWILIO_FROM_NUMBER: z.string().optional(),
  // Passkeys are bound to this domain. Defaults to APP_PUBLIC_URL's hostname.
  WEBAUTHN_RP_ID: z.string().optional(),
});

export const config = schema.parse(process.env);

// The example secrets in .env.example are public: with them anyone could sign
// their own access tokens. Production refuses to start on them (security
// review 2026-10-21), and says so in the deploy log.
const EXAMPLE_SECRETS = new Set(['dev-access-secret-change-me', 'dev-refresh-secret-change-me']);
if (config.NODE_ENV === 'production') {
  for (const key of ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET'] as const) {
    if (EXAMPLE_SECRETS.has(config[key])) {
      throw new Error(`${key} is the example value from .env.example. Set a long random one in the host's settings (node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))").`);
    }
    if (config[key].length < 32) console.warn(`[config] ${key} is shorter than 32 characters; a longer random one is safer.`);
  }
  if (config.JWT_ACCESS_SECRET === config.JWT_REFRESH_SECRET) {
    console.warn('[config] JWT_ACCESS_SECRET and JWT_REFRESH_SECRET are the same; give each its own.');
  }
}
export const corsOrigins = config.CORS_ALLOWED_ORIGINS.split(',').map(s => s.trim()).filter(Boolean);
