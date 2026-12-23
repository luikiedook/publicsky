import { describe, expect, it } from 'vitest';
import {
  base64UrlDecode,
  base64UrlEncode,
  buildVapidAuthHeader,
  concatBytes,
  encryptWebPushPayload,
  isValidPushEndpoint,
} from '../worker/services/webpush';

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
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, data));
}

describe('Web Push RFC 8291 (aes128gcm) & RFC 8292 (VAPID)', () => {
  it('encrypts a payload that decrypts cleanly with the subscriber private key', async () => {
    // Generate realistic browser push subscriber ECDH keypair + 16-byte auth secret
    const uaKeyPair = (await crypto.subtle.generateKey(
      { name: 'ECDH', namedCurve: 'P-256' },
      true,
      ['deriveBits'],
    )) as CryptoKeyPair;
    const uaPublicRaw = new Uint8Array(await crypto.subtle.exportKey('raw', uaKeyPair.publicKey));
    const authSecret = new Uint8Array(new ArrayBuffer(16));
    crypto.getRandomValues(authSecret);

    const originalPayload = JSON.stringify({
      title: 'Light rain starting in about 15 min',
      body: 'Chicago, IL · 54°F · NOAA 3 km HRRR',
      tag: 'publicsky-rain',
      url: '/?lat=41.8781&lon=-87.6298&name=Chicago%2C+IL',
      kind: 'rain',
      urgency: 'normal',
    });

    const encrypted = await encryptWebPushPayload({
      payload: originalPayload,
      p256dhB64Url: base64UrlEncode(uaPublicRaw),
      authB64Url: base64UrlEncode(authSecret),
    });

    // Parse RFC 8188 header: salt(16) || rs(4) || idlen(1) || asPublic(65) || ciphertext
    const salt = encrypted.slice(0, 16);
    const rs =
      (encrypted[16] << 24) | (encrypted[17] << 16) | (encrypted[18] << 8) | encrypted[19];
    const idlen = encrypted[20];
    expect(rs).toBe(4096);
    expect(idlen).toBe(65);

    const asPublicRaw = encrypted.slice(21, 21 + idlen);
    const ciphertext = encrypted.slice(21 + idlen);

    // Subscriber-side ECDH + HKDF decryption per RFC 8291
    const asPublicKey = await crypto.subtle.importKey(
      'raw',
      asPublicRaw,
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      [],
    );
    const sharedSecret = new Uint8Array(
      await crypto.subtle.deriveBits(
        { name: 'ECDH', public: asPublicKey },
        uaKeyPair.privateKey,
        256,
      ),
    );

    const enc = new TextEncoder();
    const prkKey = await hmacSha256(authSecret, sharedSecret);
    const ikm = await hmacSha256(
      prkKey,
      concatBytes(enc.encode('WebPush: info\0'), uaPublicRaw, asPublicRaw, [0x01]),
    );
    const prk = await hmacSha256(salt, ikm);
    const cek = (
      await hmacSha256(prk, concatBytes(enc.encode('Content-Encoding: aes128gcm\0'), [0x01]))
    ).slice(0, 16);
    const nonce = (
      await hmacSha256(prk, concatBytes(enc.encode('Content-Encoding: nonce\0'), [0x01]))
    ).slice(0, 12);

    const aesKey = await crypto.subtle.importKey('raw', cek, { name: 'AES-GCM' }, false, [
      'decrypt',
    ]);
    const decryptedPadded = new Uint8Array(
      await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce, tagLength: 128 }, aesKey, ciphertext),
    );

    // Final byte must be RFC 8188 delimiter 0x02
    expect(decryptedPadded[decryptedPadded.length - 1]).toBe(0x02);
    const decryptedText = new TextDecoder().decode(
      decryptedPadded.slice(0, decryptedPadded.length - 1),
    );
    expect(decryptedText).toBe(originalPayload);
  });

  it('produces a cryptographically verifiable ES256 VAPID Authorization header', async () => {
    const kp = (await crypto.subtle.generateKey(
      { name: 'ECDSA', namedCurve: 'P-256' },
      true,
      ['sign', 'verify'],
    )) as CryptoKeyPair;
    const rawPub = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
    const privJwk = await crypto.subtle.exportKey('jwk', kp.privateKey);
    const pubB64 = base64UrlEncode(rawPub);

    const header = await buildVapidAuthHeader({
      endpoint: 'https://web.push.apple.com/QBSomeEndpoint123',
      subject: 'mailto:alerts@publicsky.app',
      publicKeyB64Url: pubB64,
      privateKeyJwk: privJwk,
      nowSec: 1_800_000_000,
    });

    expect(header.startsWith('vapid t=')).toBe(true);
    const match = header.match(/^vapid t=([^,]+), k=(.+)$/);
    expect(match).not.toBeNull();
    const [, jwt, k] = match!;
    expect(k).toBe(pubB64);

    const [hB64, pB64, sB64] = jwt.split('.');
    const claims = JSON.parse(new TextDecoder().decode(base64UrlDecode(pB64))) as {
      aud: string;
      sub: string;
      exp: number;
    };
    expect(claims.aud).toBe('https://web.push.apple.com');
    expect(claims.sub).toBe('mailto:alerts@publicsky.app');
    expect(claims.exp).toBe(1_800_000_000 + 12 * 3600);

    const verified = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      kp.publicKey,
      base64UrlDecode(sB64),
      new TextEncoder().encode(`${hB64}.${pB64}`),
    );
    expect(verified).toBe(true);
  });

  it('validates push endpoints safely against SSRF', () => {
    expect(isValidPushEndpoint('https://fcm.googleapis.com/fcm/send/abc123')).toBe(true);
    expect(isValidPushEndpoint('https://web.push.apple.com/QA123')).toBe(true);
    expect(isValidPushEndpoint('http://fcm.googleapis.com/fcm/send/abc123')).toBe(false);
    expect(isValidPushEndpoint('https://localhost/push')).toBe(false);
    expect(isValidPushEndpoint('https://127.0.0.1/push')).toBe(false);
    expect(isValidPushEndpoint('not-a-url')).toBe(false);
  });
});
