import { describe, expect, it } from 'vitest';
import { derivePinHash, signSession, verifySession } from '../worker/auth';

describe('Cloudflare admin auth', () => {
  it('derives the same PBKDF2 hash as the admin bootstrap script', async () => {
    await expect(derivePinHash('12345678', 'dGVzdC1zYWx0LTEyMzQ1Ng', 100_000))
      .resolves.toBe('jb7YO-_mskx-d1dGd_MJGV8GdLIodP0LwX2eOtkXj3Y');
  });

  it('accepts a signed active session and rejects tampering', async () => {
    const secret = 'test-session-secret';
    const token = await signSession({ uid: 'admin-1', displayName: 'Организатор', exp: Date.now() + 60_000 }, secret);
    await expect(verifySession(token, secret)).resolves.toMatchObject({ uid: 'admin-1', displayName: 'Организатор' });
    const replacement = token.endsWith('x') ? 'y' : 'x';
    await expect(verifySession(`${token.slice(0, -1)}${replacement}`, secret)).resolves.toBeUndefined();
  });

  it('rejects an expired session', async () => {
    const token = await signSession({ uid: 'admin-1', displayName: 'Организатор', exp: Date.now() - 1 }, 'test-session-secret');
    await expect(verifySession(token, 'test-session-secret')).resolves.toBeUndefined();
  });
});
