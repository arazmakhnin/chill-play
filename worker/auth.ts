const encoder = new TextEncoder();

export interface SessionPayload {
  uid: string;
  displayName: string;
  exp: number;
}

function bytesToBase64Url(bytes: Uint8Array) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(value: string) {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
  const binary = atob(padded);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

async function hmacKey(secret: string) {
  return crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

export async function derivePinHash(pin: string, saltBase64: string, iterations: number) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: base64UrlToBytes(saltBase64), iterations }, key, 256);
  return bytesToBase64Url(new Uint8Array(bits));
}

export async function signSession(payload: SessionPayload, secret: string) {
  const body = bytesToBase64Url(encoder.encode(JSON.stringify(payload)));
  const signature = await crypto.subtle.sign('HMAC', await hmacKey(secret), encoder.encode(body));
  return `${body}.${bytesToBase64Url(new Uint8Array(signature))}`;
}

export async function verifySession(token: string | undefined, secret: string): Promise<SessionPayload | undefined> {
  if (!token) return undefined;
  const [body, signature, extra] = token.split('.');
  if (!body || !signature || extra) return undefined;
  try {
    const valid = await crypto.subtle.verify('HMAC', await hmacKey(secret), base64UrlToBytes(signature), encoder.encode(body));
    if (!valid) return undefined;
    const payload = JSON.parse(new TextDecoder().decode(base64UrlToBytes(body))) as Partial<SessionPayload>;
    if (typeof payload.uid !== 'string' || typeof payload.displayName !== 'string' || typeof payload.exp !== 'number' || payload.exp <= Date.now()) return undefined;
    return payload as SessionPayload;
  } catch {
    return undefined;
  }
}

export function cookieValue(request: Request, name: string) {
  const cookie = request.headers.get('Cookie') ?? '';
  for (const part of cookie.split(';')) {
    const [key, ...value] = part.trim().split('=');
    if (key === name) return decodeURIComponent(value.join('='));
  }
  return undefined;
}
