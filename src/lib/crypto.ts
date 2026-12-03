import crypto from 'node:crypto';

const ALGO = 'aes-256-gcm';
const PREFIX = 'enc:v1:';

function deriveKey(rawSecret: string): Buffer {
  return crypto.createHash('sha256').update(rawSecret).digest();
}

export function encryptSecret(plaintext: string, rawKey = process.env.CHANNEL_ENCRYPTION_KEY): string {
  if (!rawKey || rawKey.trim().length < 16) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error(
        'CHANNEL_ENCRYPTION_KEY (min 16 chars) is required in production to encrypt channel credentials.'
      );
    }
    return plaintext;
  }
  const key = deriveKey(rawKey);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGO, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${PREFIX}${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptSecret(stored: string, rawKey = process.env.CHANNEL_ENCRYPTION_KEY): string {
  if (!stored.startsWith(PREFIX)) {
    return stored;
  }
  if (!rawKey || rawKey.trim().length < 16) {
    throw new Error('CHANNEL_ENCRYPTION_KEY is required to decrypt stored channel credentials.');
  }
  const payload = stored.slice(PREFIX.length);
  const [ivB64, tagB64, dataB64] = payload.split(':');
  if (!ivB64 || !tagB64 || !dataB64) {
    throw new Error('Malformed encrypted credential payload.');
  }
  const key = deriveKey(rawKey);
  const decipher = crypto.createDecipheriv(ALGO, key, Buffer.from(ivB64, 'base64'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataB64, 'base64')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}
