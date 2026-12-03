import { useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Eye, EyeOff, Fingerprint, Lock, Mail, MessageSquare, PhoneCall, ShieldCheck, ChevronRight } from 'lucide-react';
import { startAuthentication, type PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/browser';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { AuthPageShell } from '@/components/auth/AuthPageShell';
import { SocialSignInButtons } from '@/components/auth/SocialSignInButtons';
import { useAuth } from '@/auth/useAuth';
import type { SignInPayload } from '@/auth/AuthContext';
import { api } from '@/lib/apiClient';
import { clearSignedOutNotice, readSignedOutNotice } from '@/lib/idleSession';
import { getRememberedEmail, rememberEmail, forgetEmail } from '@/lib/rememberedEmail';

// Email first, then "Verify it's you": passkey, password, or a one-time code
// by text, call or email. Spec: docs/specs/2026-12-03-sign-in-methods-design.md

type ApiError = { response?: { data?: { error?: { code?: string; message?: string } } } };
type CodeChannel = 'sms' | 'voice' | 'email';
type Method = { kind: 'passkey' } | { kind: 'password' } | { kind: CodeChannel; hint: string };
type Step = 'email' | 'choose' | 'password' | 'code' | 'recover';

function apiError(e: unknown) { return (e as ApiError | undefined)?.response?.data?.error; }

const CODE_LABEL: Record<CodeChannel, { title: string; sent: string; icon: ReactNode }> = {
  sms: { title: 'Text a code', sent: 'We texted a 6-digit code to', icon: <MessageSquare className="h-5 w-5" /> },
  voice: { title: 'Call with a code', sent: 'We are calling with a 6-digit code at', icon: <PhoneCall className="h-5 w-5" /> },
  email: { title: 'Email a code', sent: 'We emailed a 6-digit code to', icon: <Mail className="h-5 w-5" /> },
};

export default function LoginPage() {
  const { login, adoptSignIn } = useAuth();
  const nav = useNavigate();
  const [remembered] = useState(getRememberedEmail);
  const [email, setEmail] = useState(remembered ?? '');
  const [rememberMe, setRememberMe] = useState(true);
  const [step, setStep] = useState<Step>('email');
  const [methods, setMethods] = useState<Method[]>([]);
  const [channel, setChannel] = useState<CodeChannel>('email');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [code, setCode] = useState('');
  // Shown once the password or code is accepted, for a login with the authenticator-app step on.
  const [needsTotp, setNeedsTotp] = useState(false);
  const [totp, setTotp] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Why the browser was signed out, or a reset-password success notice: said once.
  const [notice] = useState(readSignedOutNotice);
  useEffect(clearSignedOutNotice, []);
  const [params] = useSearchParams();
  const oauthError = params.get('oauth_error');

  function go(next: Step) {
    setErr(null); setInfo(null); setNeedsTotp(false); setTotp(''); setStep(next);
  }

  function signedIn() {
    if (rememberMe) rememberEmail(email); else forgetEmail();
    nav('/', { replace: true });
  }

  /** A wrong answer, or "now the authenticator code too". */
  function failed(e: unknown, fallback: string) {
    const error = apiError(e);
    if (error?.code === 'TWO_STEP_REQUIRED') { setNeedsTotp(true); setTotp(''); setErr(null); return; }
    setErr(error?.message ?? fallback);
  }

  async function onEmail(e: React.FormEvent) {
    e.preventDefault();
    setErr(null); setBusy(true);
    try {
      const r = await api.post<{ methods: Method[] }>('/auth/sign-in/options', { email: email.trim() });
      setMethods(r.data.methods);
      go('choose');
    } catch (e: unknown) {
      setErr(apiError(e)?.message ?? 'Enter a valid email address.');
    } finally { setBusy(false); }
  }

  async function passkeySignIn() {
    setErr(null); setBusy(true);
    try {
      const opts = await api.post<{ challenge_id: string; options: PublicKeyCredentialRequestOptionsJSON }>(
        '/auth/sign-in/passkey/options', { email: email.trim() });
      const response = await startAuthentication({ optionsJSON: opts.data.options });
      const r = await api.post<SignInPayload>('/auth/sign-in/passkey/verify', { challenge_id: opts.data.challenge_id, response });
      adoptSignIn(r.data);
      signedIn();
    } catch (e: unknown) {
      // The person closed the fingerprint prompt, or the device has no passkey for this site.
      // Cancelled at the prompt, no passkey on this device, or refused by the API: one message for all.
      if (e instanceof Error) setErr('Passkey authentication failed. Please try again or use another sign-in method.');
      else failed(e, 'Passkey authentication failed. Please try again or use another sign-in method.');
    } finally { setBusy(false); }
  }

  async function sendCode(c: CodeChannel) {
    setErr(null); setBusy(true);
    try {
      await api.post('/auth/sign-in/code', { email: email.trim(), channel: c });
      setChannel(c); setCode('');
      if (step !== 'code') go('code');
      else setInfo('A new code is on its way.');
    } catch (e: unknown) {
      setErr(apiError(e)?.message ?? 'The code could not be sent.');
    } finally { setBusy(false); }
  }

  async function onPassword(e: React.FormEvent) {
    e.preventDefault();
    setErr(null); setBusy(true);
    try {
      await login(email.trim(), password, needsTotp ? totp : undefined);
      signedIn();
    } catch (e: unknown) { failed(e, 'Sign-in failed'); } finally { setBusy(false); }
  }

  async function onCode(e: React.FormEvent) {
    e.preventDefault();
    setErr(null); setBusy(true);
    try {
      const r = await api.post<SignInPayload>('/auth/sign-in/code/verify', {
        email: email.trim(), channel, code, ...(needsTotp ? { totp_code: totp } : {}),
      });
      adoptSignIn(r.data);
      signedIn();
    } catch (e: unknown) { failed(e, 'Sign-in failed'); } finally { setBusy(false); }
  }

  const hintFor = (c: CodeChannel) => {
    const m = methods.find(x => x.kind === c);
    return m && 'hint' in m ? m.hint : '';
  };

  const totpField = needsTotp && (
    <div className="space-y-2">
      <Label htmlFor="totp">Code from your authenticator app</Label>
      <Input
        id="totp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus
        className="font-mono tracking-widest" placeholder="6 digits"
        value={totp} onChange={e => setTotp(e.target.value.replace(/\D/g, ''))} required
      />
      <p className="text-xs text-muted-foreground">Lost the phone it is on? A firm admin can turn the second step off for you.</p>
    </div>
  );

  const back = (
    <button type="button" onClick={() => go('choose')} className="inline-flex items-center gap-1 text-sm text-link hover:underline">
      <ArrowLeft className="h-4 w-4" /> Try another way
    </button>
  );

  const whoChip = (
    <div className="mb-4 flex items-center justify-between rounded-md bg-muted px-3 py-2 text-sm">
      <span className="truncate">{email}</span>
      <button type="button" className="ml-3 shrink-0 text-link hover:underline" onClick={() => { go('email'); setPassword(''); }}>Change</button>
    </div>
  );

  return (
    <AuthPageShell>
      {step === 'email' && (
        <>
          <CardHeader>
            <CardTitle className="text-left text-2xl font-semibold">Sign in</CardTitle>
          </CardHeader>
          <CardContent>
            {notice && <p className="mb-4 rounded-md bg-muted p-3 text-sm text-muted-foreground">{notice}</p>}
            {oauthError && <p className="mb-4 rounded-md bg-destructive/10 p-3 text-sm text-destructive">{oauthError}</p>}
            <form className="space-y-4" onSubmit={onEmail}>
              <div className="space-y-2">
                <Label htmlFor="email">Email</Label>
                <Input id="email" type="email" autoComplete="username webauthn" autoFocus value={email} onChange={e => setEmail(e.target.value)} required />
                {remembered && email === remembered && (
                  <button
                    type="button"
                    className="text-xs text-link hover:underline"
                    onClick={() => { forgetEmail(); setEmail(''); }}
                  >
                    Not you? Sign in with a different account
                  </button>
                )}
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" className="h-4 w-4 accent-primary" checked={rememberMe} onChange={e => setRememberMe(e.target.checked)} />
                Remember me
              </label>
              {err && <p className="text-sm text-destructive">{err}</p>}
              <Button type="submit" className="h-11 w-full rounded-lg font-medium" disabled={busy}>
                <Lock className="mr-2 h-4 w-4" />{busy ? 'One moment…' : 'Sign in'}
              </Button>
            </form>
            <SocialSignInButtons />
            <p className="mt-4 text-center text-sm text-muted-foreground">Don't have an account? Contact your administrator</p>
          </CardContent>
        </>
      )}

      {step === 'choose' && (
        <>
          <CardHeader>
            <CardTitle className="text-center text-2xl font-semibold">Verify it's you</CardTitle>
            <p className="text-center text-sm text-muted-foreground">Choose how you want to verify your identity.</p>
          </CardHeader>
          <CardContent>
            {whoChip}
            {err && <p className="mb-3 text-sm text-destructive">{err}</p>}
            <div className="space-y-3">
              {methods.map(m => {
                if (m.kind === 'passkey') {
                  return <MethodButton key="passkey" icon={<Fingerprint className="h-5 w-5" />} title="Use passkey" disabled={busy} onClick={() => void passkeySignIn()} />;
                }
                if (m.kind === 'password') {
                  return <MethodButton key="password" icon={<Lock className="h-5 w-5" />} title="Enter password" disabled={busy} onClick={() => go('password')} />;
                }
                const l = CODE_LABEL[m.kind];
                return <MethodButton key={m.kind} icon={l.icon} title={l.title} detail={m.hint} disabled={busy} onClick={() => void sendCode(m.kind)} />;
              })}
              <MethodButton icon={<ShieldCheck className="h-5 w-5" />} title="Verify identity a different way (takes longer)" disabled={busy} onClick={() => go('recover')} />
            </div>
          </CardContent>
        </>
      )}

      {step === 'password' && (
        <>
          <CardHeader className="items-center text-center">
            <CardTitle className="text-2xl font-semibold">Enter your password</CardTitle>
            <p className="text-sm font-semibold">{email}</p>
            <button type="button" className="text-sm text-link underline" onClick={() => { go('email'); setPassword(''); }}>
              Use a different account
            </button>
          </CardHeader>
          <CardContent>
            <form className="space-y-4" onSubmit={onPassword}>
              <input type="email" autoComplete="username" value={email} readOnly hidden />
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="password">Password</Label>
                  <button
                    type="button"
                    onClick={() => setShowPassword(s => !s)}
                    className="inline-flex items-center gap-1 text-sm text-link hover:underline"
                    tabIndex={-1}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    {showPassword ? 'Hide' : 'Show'}
                  </button>
                </div>
                <Input id="password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" autoFocus
                  value={password} onChange={e => { setPassword(e.target.value); setNeedsTotp(false); }} required />
              </div>
              {totpField}
              {err && <p className="text-sm text-destructive">{err}</p>}
              <Button type="submit" className="h-11 w-full rounded-lg font-medium" disabled={busy || (needsTotp && totp.length !== 6)}>
                {busy ? 'Signing in…' : 'Continue'}
              </Button>
            </form>
            {/* QBO offers the passkey right here too, so there is no need to go back to the list. */}
            {methods.some(m => m.kind === 'passkey') && (
              <>
                <div className="my-5 flex items-center gap-3">
                  <div className="h-px flex-1 bg-border" />
                  <span className="text-xs uppercase text-muted-foreground">or</span>
                  <div className="h-px flex-1 bg-border" />
                </div>
                <Button type="button" variant="outline" className="h-11 w-full rounded-lg border-primary font-medium text-primary"
                  disabled={busy} onClick={() => void passkeySignIn()}>
                  <Fingerprint className="mr-2 h-4 w-4" /> Sign in with a passkey
                </Button>
              </>
            )}
            <div className="mt-4 flex flex-col items-center gap-3">
              <Link to="/forgot-password" className="text-sm font-medium text-link hover:underline">Forgot password?</Link>
              {back}
            </div>
          </CardContent>
        </>
      )}

      {step === 'code' && (
        <>
          <CardHeader>
            <CardTitle className="text-left text-2xl font-semibold">Enter your code</CardTitle>
            <p className="text-sm text-muted-foreground">
              {CODE_LABEL[channel].sent} <span className="font-medium text-foreground">{hintFor(channel)}</span>. It expires in 10 minutes.
            </p>
          </CardHeader>
          <CardContent>
            <form className="space-y-4" onSubmit={onCode}>
              <div className="space-y-2">
                <Label htmlFor="code">Verification code</Label>
                <Input
                  id="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus
                  className="font-mono tracking-widest" placeholder="6 digits"
                  value={code} onChange={e => { setCode(e.target.value.replace(/\D/g, '')); setNeedsTotp(false); }} required
                />
              </div>
              {totpField}
              {info && <p className="text-sm text-muted-foreground">{info}</p>}
              {err && <p className="text-sm text-destructive">{err}</p>}
              <Button type="submit" className="h-11 w-full rounded-lg font-medium" disabled={busy || code.length !== 6 || (needsTotp && totp.length !== 6)}>
                {busy ? 'Checking…' : 'Continue'}
              </Button>
            </form>
            <div className="mt-4 flex items-center justify-between">
              {back}
              <button type="button" className="text-sm text-link hover:underline disabled:opacity-50" disabled={busy} onClick={() => void sendCode(channel)}>
                Send a new code
              </button>
            </div>
          </CardContent>
        </>
      )}

      {step === 'recover' && (
        <>
          <CardHeader>
            <CardTitle className="text-left text-2xl font-semibold">Other ways in</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <div className="rounded-lg border p-4">
              <p className="font-medium">Reset your password by email</p>
              <p className="mt-1 text-muted-foreground">We'll email a link to {email} so you can choose a new password.</p>
              <Link to="/forgot-password" className="mt-2 inline-block text-link hover:underline">Reset password</Link>
            </div>
            <div className="rounded-lg border p-4">
              <p className="font-medium">Ask your firm admin</p>
              <p className="mt-1 text-muted-foreground">
                No longer have this email, phone or passkey? A firm admin can confirm who you are, reset your password,
                and turn off the authenticator-app step for you.
              </p>
            </div>
            {back}
          </CardContent>
        </>
      )}
    </AuthPageShell>
  );
}

function MethodButton(props: { icon: ReactNode; title: string; detail?: string; disabled?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={props.onClick}
      disabled={props.disabled}
      className="flex w-full items-center gap-4 rounded-xl border bg-card px-4 py-3 text-left shadow-sm transition hover:bg-muted/50 disabled:opacity-60"
    >
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-muted text-foreground">{props.icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold">{props.title}</span>
        {props.detail && <span className="block text-xs text-muted-foreground">{props.detail}</span>}
      </span>
      <ChevronRight className="h-4 w-4 text-muted-foreground" />
    </button>
  );
}
