import { config } from '../../config.js';

// Text and voice-call sign-in codes, through Twilio's REST API (plain fetch —
// no SDK). Spec: docs/specs/2026-12-03-sign-in-methods-design.md
//
// Like emailService: without TWILIO_* set, the message is logged instead of
// sent, so local dev and the tests need no account. In production without
// them the text/call options are simply not offered (phoneCodesAvailable).

function twilio(): { sid: string; token: string; from: string } | null {
  const { TWILIO_ACCOUNT_SID: sid, TWILIO_AUTH_TOKEN: token, TWILIO_FROM_NUMBER: from } = config;
  return sid && token && from ? { sid, token, from } : null;
}

/** Whether a text or call code can reach anyone: sent for real, or logged outside production. */
export function phoneCodesAvailable(): boolean {
  return twilio() !== null || config.NODE_ENV !== 'production';
}

async function post(path: 'Messages' | 'Calls', body: Record<string, string>): Promise<boolean> {
  const t = twilio();
  if (!t) return false;
  try {
    const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${t.sid}/${path}.json`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(`${t.sid}:${t.token}`).toString('base64')}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({ From: t.from, ...body }).toString(),
    });
    if (!r.ok) { console.error(`[sms] Twilio refused ${path}: ${r.status} ${await r.text()}`); return false; }
    return true;
  } catch (e: unknown) {
    console.error(`[sms] Twilio ${path} failed:`, e);
    return false;
  }
}

export async function sendTextCode(to: string, code: string, appName = 'Accmatica'): Promise<boolean> {
  if (!twilio()) {
    console.log(`[sms] TWILIO_* is not set — logging instead of sending. to=${to} text code=${code}`);
    return false;
  }
  return post('Messages', { To: to, Body: `${code} is your ${appName} verification code. It expires in 10 minutes.` });
}

export async function sendVoiceCode(to: string, code: string, appName = 'Accmatica'): Promise<boolean> {
  if (!twilio()) {
    console.log(`[sms] TWILIO_* is not set — logging instead of calling. to=${to} voice code=${code}`);
    return false;
  }
  // Digits read one at a time, twice.
  const spoken = code.split('').join(', ');
  const twiml = `<Response><Say>Your ${appName} verification code is ${spoken}. Again, your code is ${spoken}.</Say></Response>`;
  return post('Calls', { To: to, Twiml: twiml });
}
