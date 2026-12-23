import type { PushNotificationPayload, PushSubscriptionInput } from '../../shared/types';

const TEXT_ENCODER = new TextEncoder();

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function base64UrlDecode(str: string): Uint8Array<ArrayBuffer> {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (str.length % 4)) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function concatBytes(...parts: Array<Uint8Array | number[]>): Uint8Array<ArrayBuffer> {
  let total = 0;
  for (const part of parts) total += part.length;
  const out = new Uint8Array(new ArrayBuffer(total));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

async function hmacSha256(
  keyBytes: Uint8Array<ArrayBuffer>,
  data: Uint8Array<ArrayBuffer>,
): Promise<Uint8Array<ArrayBuffer>> {
  const key = await crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, data);
  return new Uint8Array(sig);
}

/**
 * Validate a browser push subscription endpoint to prevent SSRF to non-HTTPS or private hosts.
 */
export function isValidPushEndpoint(endpoint: string): boolean {
  if (!endpoint || endpoint.length > 2048) return false;
  try {
    const url = new URL(endpoint);
    if (url.protocol !== 'https:') return false;
    const host = url.hostname.toLowerCase();
    if (
      !host ||
      host === 'localhost' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      /^\d+\.\d+\.\d+\.\d+$/.test(host) ||
      host.includes(':')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export interface VapidConfig {
  subject: string;
  publicKeyB64Url: string;
  privateKeyJwk: JsonWebKey;
}

/**
 * Build an RFC 8292 VAPID Authorization header using ES256 (ECDSA P-256 + SHA-256).
 */
export async function buildVapidAuthHeader(params: {
  endpoint: string;
  subject: string;
  publicKeyB64Url: string;
  privateKeyJwk: JsonWebKey;
  nowSec?: number;
  lifetimeSec?: number;
}): Promise<string> {
  const origin = new URL(params.endpoint).origin;
  const nowSec = params.nowSec ?? Math.floor(Date.now() / 1000);
  const exp = nowSec + (params.lifetimeSec ?? 12 * 3600);

  const headerB64 = base64UrlEncode(TEXT_ENCODER.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claimsB64 = base64UrlEncode(
    TEXT_ENCODER.encode(JSON.stringify({ aud: origin, exp, sub: params.subject })),
  );
  const signingInput = `${headerB64}.${claimsB64}`;

  const privateKey = await crypto.subtle.importKey(
    'jwk',
    params.privateKeyJwk,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  );

  const signature = new Uint8Array(
    await crypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      privateKey,
      TEXT_ENCODER.encode(signingInput),
    ),
  );

  const jwt = `${signingInput}.${base64UrlEncode(signature)}`;
  return `vapid t=${jwt}, k=${params.publicKeyB64Url}`;
}

/**
 * Encrypt a Web Push payload strictly following RFC 8291 (aes128gcm) and RFC 8188.
 * Zero external dependencies — pure Web Crypto API (compatible with APNs, FCM, and Mozilla Autopush).
 */
export async function encryptWebPushPayload(params: {
  payload: string | Uint8Array;
  p256dhB64Url: string;
  authB64Url: string;
  ephemeralKeyPair?: CryptoKeyPair;
  salt?: Uint8Array<ArrayBuffer>;
}): Promise<Uint8Array<ArrayBuffer>> {
  const uaPublicBytes = base64UrlDecode(params.p256dhB64Url);
  if (uaPublicBytes.length !== 65 || uaPublicBytes[0] !== 0x04) {
    throw new Error('Invalid subscriber p256dh key (expected 65-byte uncompressed P-256 point).');
  }

  const authSecretBytes = base64UrlDecode(params.authB64Url);
  if (authSecretBytes.length !== 16) {
    throw new Error('Invalid subscriber auth secret (expected 16 bytes).');
  }

  const asKeyPair =
    params.ephemeralKeyPair ??
    ((await crypto.subtle.generateKey(
      { name: 'ECDH', namedCurve: 'P-256' },
      true,
      ['deriveBits'],
    )) as CryptoKeyPair);

  const exportedPublic = await crypto.subtle.exportKey('raw', asKeyPair.publicKey);
  if (!(exportedPublic instanceof ArrayBuffer)) {
    throw new Error('Expected raw ArrayBuffer for ephemeral P-256 public key.');
  }
  const asPublicBytes = new Uint8Array(exportedPublic);

  const salt =
    params.salt ??
    (() => {
      const s = new Uint8Array(new ArrayBuffer(16));
      crypto.getRandomValues(s);
      return s;
    })();

  const uaPublicKey = await crypto.subtle.importKey(
    'raw',
    uaPublicBytes,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  );

  // Runtime Web Crypto ECDH strictly takes `{ name: 'ECDH', public }`;
  // assign via variable to satisfy older @cloudflare/workers-types ($public) without weakening runtime contract
  const ecdhAlgorithm: SubtleCryptoDeriveKeyAlgorithm & { public: CryptoKey } = {
    name: 'ECDH',
    public: uaPublicKey,
  };
  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits(ecdhAlgorithm, asKeyPair.privateKey, 256),
  );

  // RFC 8291 §3.3: IKM = HKDF(salt=auth_secret, IKM=ecdh_secret, info="WebPush: info\0" || ua_pub || as_pub, L=32)
  const prkKey = await hmacSha256(authSecretBytes, ecdhSecret);
  const keyInfo = concatBytes(
    TEXT_ENCODER.encode('WebPush: info\0'),
    uaPublicBytes,
    asPublicBytes,
    [0x01],
  );
  const ikm = await hmacSha256(prkKey, keyInfo);

  // RFC 8188: PRK = HKDF-Extract(salt, IKM)
  const prk = await hmacSha256(salt, ikm);
  const cekFull = await hmacSha256(
    prk,
    concatBytes(TEXT_ENCODER.encode('Content-Encoding: aes128gcm\0'), [0x01]),
  );
  const cek = cekFull.slice(0, 16);

  const nonceFull = await hmacSha256(
    prk,
    concatBytes(TEXT_ENCODER.encode('Content-Encoding: nonce\0'), [0x01]),
  );
  const nonce = nonceFull.slice(0, 12);

  const plaintextBytes =
    typeof params.payload === 'string'
      ? TEXT_ENCODER.encode(params.payload)
      : params.payload;

  // Final record delimiter 0x02 (RFC 8188 §2)
  const paddedPlaintext = concatBytes(plaintextBytes, [0x02]);

  const aesKey = await crypto.subtle.importKey('raw', cek, { name: 'AES-GCM' }, false, ['encrypt']);
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: nonce, tagLength: 128 },
      aesKey,
      paddedPlaintext,
    ),
  );

  // RFC 8188 header: salt (16) || rs (4, 4096 BE) || idlen (1, 65) || as_public (65) || ciphertext
  const rs = new Uint8Array([0x00, 0x00, 0x10, 0x00]); // 4096
  const idlen = new Uint8Array([asPublicBytes.length]);
  return concatBytes(salt, rs, idlen, asPublicBytes, ciphertext);
}

export interface WebPushSendResult {
  ok: boolean;
  status: number;
  expired: boolean;
  error?: string;
}

/**
 * Encrypt and send a Web Push notification to a browser push endpoint.
 */
export async function sendWebPushNotification(
  subscription: PushSubscriptionInput,
  payload: PushNotificationPayload,
  vapid: VapidConfig,
  options?: { ttlSec?: number; topic?: string; timeoutMs?: number },
): Promise<WebPushSendResult> {
  if (!isValidPushEndpoint(subscription.endpoint)) {
    return { ok: false, status: 400, expired: false, error: 'Invalid push endpoint URL.' };
  }

  let body: Uint8Array<ArrayBuffer>;
  let authHeader: string;
  try {
    body = await encryptWebPushPayload({
      payload: JSON.stringify(payload),
      p256dhB64Url: subscription.keys.p256dh,
      authB64Url: subscription.keys.auth,
    });
    authHeader = await buildVapidAuthHeader({
      endpoint: subscription.endpoint,
      subject: vapid.subject,
      publicKeyB64Url: vapid.publicKeyB64Url,
      privateKeyJwk: vapid.privateKeyJwk,
    });
  } catch (err: unknown) {
    return {
      ok: false,
      status: 400,
      expired: false,
      error: err instanceof Error ? err.message : 'Web Push encryption failed.',
    };
  }

  const headers: Record<string, string> = {
    Authorization: authHeader,
    'Content-Encoding': 'aes128gcm',
    'Content-Type': 'application/octet-stream',
    TTL: String(options?.ttlSec ?? (payload.kind === 'severe' ? 3600 : 900)),
    Urgency: payload.urgency === 'high' ? 'high' : 'normal',
  };
  if (options?.topic) {
    // Web Push Topic header must be <= 32 URL-safe chars
    headers.Topic = options.topic.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options?.timeoutMs ?? 8000);
  try {
    const res = await fetch(subscription.endpoint, {
      method: 'POST',
      headers,
      body,
      signal: controller.signal,
    });

    if (res.ok) {
      return { ok: true, status: res.status, expired: false };
    }

    const expired = res.status === 404 || res.status === 410;
    let detail = '';
    try {
      detail = (await res.text()).slice(0, 200);
    } catch {
      // ignore body read error
    }
    return {
      ok: false,
      status: res.status,
      expired,
      error: detail || `Push service returned HTTP ${res.status}`,
    };
  } catch (err: unknown) {
    return {
      ok: false,
      status: 0,
      expired: false,
      error: err instanceof Error ? err.message : 'Push network error',
    };
  } finally {
    clearTimeout(timer);
  }
}
