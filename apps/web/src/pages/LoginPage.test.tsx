// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import LoginPage from './LoginPage';

const { apiGet, apiPost, adoptSignIn } = vi.hoisted(() => ({ apiGet: vi.fn(), apiPost: vi.fn(), adoptSignIn: vi.fn() }));

vi.mock('@/auth/useAuth', () => ({ useAuth: () => ({ login: vi.fn(), adoptSignIn }) }));
vi.mock('@/lib/apiClient', () => ({ api: { get: apiGet, post: apiPost }, API_URL: '' }));

describe('LoginPage: email first, then "Verify it\'s you"', () => {
  let host: HTMLDivElement; let root: Root;
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    apiGet.mockResolvedValue({ data: { google: false, microsoft: false } });
    host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
  });
  afterEach(() => { act(() => root.unmount()); host.remove(); vi.clearAllMocks(); });

  const click = async (text: string) => {
    const el = [...host.querySelectorAll('button')].find(b => b.textContent?.includes(text));
    if (!el) throw new Error(`no button "${text}"`);
    await act(async () => { el.click(); });
  };

  it('lists the ways to sign in, and sends an emailed code from the list', async () => {
    apiPost.mockImplementation((url: string) => Promise.resolve({ data: url === '/auth/sign-in/options' ? { methods: [
      { kind: 'passkey' }, { kind: 'password' },
      { kind: 'sms', hint: '(***) ***-**71' }, { kind: 'voice', hint: '(***) ***-**71' },
      { kind: 'email', hint: 'K*****8@gmail.com' },
    ] } : { ok: true } }));
    await act(async () => { root.render(<MemoryRouter><LoginPage /></MemoryRouter>); });

    const input = host.querySelector<HTMLInputElement>('#email')!;
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      set.call(input, 'khanriham38@gmail.com');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => { host.querySelector('form')!.requestSubmit(); });

    expect(host.textContent).toContain("Verify it's you");
    for (const label of ['Use passkey', 'Enter password', 'Text a code', 'Call with a code', 'Email a code', 'Verify identity a different way']) {
      expect(host.textContent).toContain(label);
    }
    expect(host.textContent).toContain('K*****8@gmail.com');

    await click('Email a code');
    expect(apiPost).toHaveBeenCalledWith('/auth/sign-in/code', { email: 'khanriham38@gmail.com', channel: 'email' });
    expect(host.textContent).toContain('Enter your code');
  });
});
