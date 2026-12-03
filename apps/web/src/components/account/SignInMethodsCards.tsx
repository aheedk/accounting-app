import { useCallback, useEffect, useState } from 'react';
import { startRegistration, type PublicKeyCredentialCreationOptionsJSON } from '@simplewebauthn/browser';
import { api } from '@/lib/apiClient';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { pickErr } from '@/lib/apiErrors';
import { fmtDateTime } from '@/lib/dates';

/** "Dec 3, 2026", in the viewer's own timezone. */
const addedOn = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
import { flashMessage } from '@/lib/flash';

// My account: the passkeys and the phone the sign-in page's "Verify it's you"
// offers. Spec: docs/specs/2026-12-03-sign-in-methods-design.md

type Passkey = { id: string; label: string; created_at: string; last_used_at: string | null };

export function PasskeysCard() {
  const [passkeys, setPasskeys] = useState<Passkey[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const supported = typeof window !== 'undefined' && 'PublicKeyCredential' in window;

  const reload = useCallback(async () => {
    try { setPasskeys((await api.get<{ passkeys: Passkey[] }>('/auth/passkeys')).data.passkeys); }
    catch (e: unknown) { setErr(pickErr(e)); }
  }, []);
  useEffect(() => { void reload(); }, [reload]);

  async function add() {
    setErr(null); setBusy(true);
    try {
      const opts = await api.post<{ challenge_id: string; options: PublicKeyCredentialCreationOptionsJSON }>('/auth/passkeys/options');
      const response = await startRegistration({ optionsJSON: opts.data.options });
      await api.post('/auth/passkeys', { challenge_id: opts.data.challenge_id, response });
      flashMessage('Passkey added. Choose "Use passkey" next time you sign in.', 4000);
      await reload();
    } catch (e: unknown) {
      if (e instanceof Error && e.name === 'InvalidStateError') setErr('This device already has a passkey for your login.');
      else if (e instanceof Error && e.name === 'NotAllowedError') setErr('The passkey was not added.');
      else setErr(pickErr(e));
    } finally { setBusy(false); }
  }

  async function remove(p: Passkey) {
    if (!window.confirm(`Remove the passkey "${p.label}"? You won't be able to sign in with it any more.`)) return;
    setErr(null);
    try { await api.delete(`/auth/passkeys/${p.id}`); await reload(); }
    catch (e: unknown) { setErr(pickErr(e)); }
  }

  return (
    <Card>
      <CardHeader><CardTitle>Passkeys</CardTitle></CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p className="text-muted-foreground">
          Sign in with Touch ID, Face ID, or Windows Hello instead of a password. You can add one for each device you use.
        </p>
        {passkeys && passkeys.length === 0 && <p className="rounded-md border border-dashed px-3 py-2 text-muted-foreground">No passkeys registered</p>}
        {passkeys && passkeys.length > 0 && (
          <ul className="divide-y rounded-md border">
            {passkeys.map(p => (
              <li key={p.id} className="flex items-center justify-between px-3 py-2">
                <span>
                  <span className="font-medium">{p.label}</span>
                  <span className="block text-xs text-muted-foreground">
                    Added {addedOn(p.created_at)}{p.last_used_at ? ` · Last used ${fmtDateTime(p.last_used_at)}` : ''}
                  </span>
                </span>
                <Button variant="outline" size="sm" onClick={() => void remove(p)}>Remove</Button>
              </li>
            ))}
          </ul>
        )}
        {err && <p className="text-destructive">{err}</p>}
        {supported
          ? <Button size="sm" disabled={busy} onClick={() => void add()}>{busy ? 'Waiting for your device…' : '+ Add a passkey'}</Button>
          : <p className="text-muted-foreground">This browser cannot make passkeys.</p>}
      </CardContent>
    </Card>
  );
}

export function PhoneCard({ phone, available, onChanged }: { phone: string | null; available: boolean; onChanged: () => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const [number, setNumber] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function reset() { setEditing(false); setNumber(''); setSentTo(null); setCode(''); setErr(null); }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setErr(null); setBusy(true);
    try { setSentTo((await api.post<{ hint: string }>('/auth/phone', { phone: number })).data.hint); }
    catch (e: unknown) { setErr(pickErr(e)); } finally { setBusy(false); }
  }

  async function confirm(e: React.FormEvent) {
    e.preventDefault();
    setErr(null); setBusy(true);
    try {
      await api.post('/auth/phone/confirm', { code });
      flashMessage('Phone number saved. You can now get sign-in codes by text or call.', 4000);
      reset();
      await onChanged();
    } catch (e: unknown) { setErr(pickErr(e)); } finally { setBusy(false); }
  }

  async function remove() {
    setErr(null);
    try { await api.delete('/auth/phone'); await onChanged(); }
    catch (e: unknown) { setErr(pickErr(e)); }
  }

  return (
    <Card>
      <CardHeader><CardTitle>Phone for sign-in codes</CardTitle></CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p className="text-muted-foreground">Get a one-time code by text or phone call when you sign in.</p>
        {!available && <p className="text-muted-foreground">Text messages are not set up for this site yet.</p>}
        {phone && !editing && (
          <div className="flex items-center justify-between">
            <span>{phone}<span className="ml-2 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800">Verified</span></span>
            <span className="space-x-2">
              {available && <Button variant="outline" size="sm" onClick={() => setEditing(true)}>Change</Button>}
              <Button variant="outline" size="sm" onClick={() => void remove()}>Remove</Button>
            </span>
          </div>
        )}
        {!phone && !editing && available && <Button size="sm" onClick={() => setEditing(true)}>Add a phone number</Button>}
        {editing && !sentTo && (
          <form className="flex items-end gap-2" onSubmit={send}>
            <div className="flex-1 space-y-1">
              <Label htmlFor="signin-phone">Mobile number</Label>
              <Input id="signin-phone" type="tel" autoComplete="tel" placeholder="(555) 555-0100" value={number} onChange={e => setNumber(e.target.value)} required />
            </div>
            <Button type="submit" size="sm" disabled={busy}>Text me a code</Button>
            <Button type="button" variant="outline" size="sm" onClick={reset}>Cancel</Button>
          </form>
        )}
        {editing && sentTo && (
          <form className="flex items-end gap-2" onSubmit={confirm}>
            <div className="flex-1 space-y-1">
              <Label htmlFor="phone-code">Code texted to {sentTo}</Label>
              <Input id="phone-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} className="font-mono tracking-widest"
                value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))} required />
            </div>
            <Button type="submit" size="sm" disabled={busy || code.length !== 6}>Confirm</Button>
            <Button type="button" variant="outline" size="sm" onClick={reset}>Cancel</Button>
          </form>
        )}
        {err && <p className="text-destructive">{err}</p>}
      </CardContent>
    </Card>
  );
}
