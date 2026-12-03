import { z } from 'zod';
import { passwordProblem } from '../passwords.js';

export const loginRequestSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(8).max(200),
  // The 6-digit code from an authenticator app, for a login that has the second step on.
  code: z.string().regex(/^\d{6}$/).optional(),
  // 'mobile' gets its refresh token back in the JSON body (no httpOnly
  // cookie reaches a native client) and a shorter refresh-token lifetime.
  client: z.enum(['web', 'mobile']).optional(),
});
export type LoginRequest = z.infer<typeof loginRequestSchema>;

// The person's own email and name are checked by the service, which knows them.
const newPassword = z.string().max(200).superRefine((value, ctx) => {
  const problem = passwordProblem(value);
  if (problem) ctx.addIssue({ code: z.ZodIssueCode.custom, message: problem });
});

export const passwordChangeSchema = z.object({
  current_password: z.string().min(1).max(200),
  new_password: newPassword,
});
export type PasswordChange = z.infer<typeof passwordChangeSchema>;

export const refreshMobileSchema = z.object({ refresh_token: z.string().min(1) });
export type RefreshMobileRequest = z.infer<typeof refreshMobileSchema>;

export const twoStepCodeSchema = z.object({ code: z.string().regex(/^\d{6}$/, 'Enter the 6 digits') });
export const twoStepOffSchema = z.object({ password: z.string().min(1).max(200) });

// The firm's sign-in settings, which a firm admin sets for every login.
export const IDLE_SIGN_OUT_MINUTES = [15, 30, 60, 120, 180] as const;
export const firmSecuritySchema = z.object({
  require_two_step: z.boolean().optional(),
  idle_sign_out_minutes: z.number().int().refine(
    (n): n is (typeof IDLE_SIGN_OUT_MINUTES)[number] => (IDLE_SIGN_OUT_MINUTES as readonly number[]).includes(n),
    'Choose 15, 30, 60, 120 or 180 minutes',
  ).optional(),
});
export type FirmSecurity = z.infer<typeof firmSecuritySchema>;

// Invitation links in place of an admin-typed password, and self-service
// forgot-password. docs/specs/2026-11-15-user-invitations-and-signin-design.md
export const acceptInvitationSchema = z.object({
  token: z.string().min(1),
  password: newPassword,
  full_name: z.string().trim().min(1).max(200).optional(),
});
export type AcceptInvitation = z.infer<typeof acceptInvitationSchema>;

export const tokenLookupSchema = z.object({ token: z.string().min(1) });
export type TokenLookup = z.infer<typeof tokenLookupSchema>;

export const forgotPasswordSchema = z.object({ email: z.string().email().max(254) });
export type ForgotPassword = z.infer<typeof forgotPasswordSchema>;

export const resetPasswordSchema = z.object({ token: z.string().min(1), password: newPassword });
export type ResetPassword = z.infer<typeof resetPasswordSchema>;

export const loginResponseSchema = z.object({
  access_token: z.string(),
  user: z.object({
    id: z.string().uuid(),
    email: z.string().email(),
    full_name: z.string(),
    role: z.enum(['firm_admin', 'accountant', 'staff', 'viewer', 'client']),
    firm_id: z.string().uuid(),
  }),
  businesses: z.array(z.object({
    id: z.string().uuid(),
    name: z.string(),
    role_override: z.enum(['firm_admin', 'accountant', 'staff', 'viewer', 'client']).nullable(),
  })),
});
export type LoginResponse = z.infer<typeof loginResponseSchema>;

// ── Choosing how to sign in (docs/specs/2026-12-03-sign-in-methods-design.md)
export const SIGN_IN_CODE_CHANNELS = ['email', 'sms', 'voice'] as const;
export type SignInCodeChannel = (typeof SIGN_IN_CODE_CHANNELS)[number];
export type SignInMethod =
  | { kind: 'passkey' }
  | { kind: 'password' }
  | { kind: 'sms' | 'voice' | 'email'; hint: string };

export const signInOptionsSchema = z.object({ email: z.string().email().max(254) });
export const sendSignInCodeSchema = z.object({
  email: z.string().email().max(254),
  channel: z.enum(SIGN_IN_CODE_CHANNELS),
});
export const verifySignInCodeSchema = z.object({
  email: z.string().email().max(254),
  channel: z.enum(SIGN_IN_CODE_CHANNELS),
  code: z.string().regex(/^\d{6}$/, 'Enter the 6 digits'),
  // The authenticator-app code, for a login with the second step on.
  totp_code: z.string().regex(/^\d{6}$/).optional(),
  client: z.enum(['web', 'mobile']).optional(),
});
export const passkeyOptionsSchema = z.object({ email: z.string().email().max(254).optional() });
// The browser's WebAuthn response is checked in full by @simplewebauthn/server.
export const passkeyVerifySchema = z.object({
  challenge_id: z.string().uuid(),
  response: z.record(z.unknown()),
  client: z.enum(['web', 'mobile']).optional(),
});
export const passkeyRegisterVerifySchema = z.object({
  challenge_id: z.string().uuid(),
  response: z.record(z.unknown()),
  label: z.string().trim().min(1).max(60).optional(),
});
// US numbers may be typed without +1; anything else needs its country code.
export const signInPhoneSchema = z.object({
  phone: z.string().trim().min(7).max(25).regex(/^[+\d\s().-]+$/, 'Enter a phone number'),
});
export const phoneConfirmSchema = z.object({ code: z.string().regex(/^\d{6}$/, 'Enter the 6 digits') });
