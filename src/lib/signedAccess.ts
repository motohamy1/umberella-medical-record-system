import crypto from 'node:crypto';

function getSigningSecret(): string {
  const secret = process.env.SIGNED_MEDIA_SECRET;
  if (secret && secret.trim().length >= 16) {
    return secret;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('SIGNED_MEDIA_SECRET must be configured in production (min 16 chars).');
  }
  return 'dev-only-signed-media-secret-key';
}

export interface SignedMediaInfo {
  signedUrl: string;
  expiresAt: number;
  token: string;
}

export function generateSignedMediaUrl(imagePath: string, expiresInSeconds: number = 300): string {
  const cleanPath = imagePath.startsWith('/') ? imagePath : `/${imagePath}`;
  const exp = Date.now() + expiresInSeconds * 1000;
  const dataToSign = `${cleanPath}:${exp}`;
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(dataToSign)
    .digest('hex')
    .slice(0, 16);

  return `/api/media/imaging?path=${encodeURIComponent(cleanPath)}&exp=${exp}&sig=${sig}`;
}

export function verifySignedMediaToken(cleanPath: string, exp: number, sig: string): boolean {
  if (Date.now() > exp) {
    return false;
  }
  const dataToSign = `${cleanPath}:${exp}`;
  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(dataToSign)
    .digest('hex')
    .slice(0, 16);
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length) {
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}
