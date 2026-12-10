export const DISPOSABLE_EMAIL_DOMAINS = new Set<string>([
  '10minutemail.com',
  '10minutemail.net',
  '10minutemail.org',
  '20minutemail.com',
  'burnermail.io',
  'crazymailing.com',
  'discard.email',
  'dispostable.com',
  'dropmail.me',
  'emailondeck.com',
  'fakeinbox.com',
  'getairmail.com',
  'getnada.com',
  'grr.la',
  'guerrillamail.biz',
  'guerrillamail.com',
  'guerrillamail.de',
  'guerrillamail.info',
  'guerrillamail.net',
  'guerrillamail.org',
  'harakirimail.com',
  'inboxkitten.com',
  'mailcatch.com',
  'maildrop.cc',
  'mailinator.com',
  'mailinator.net',
  'mailnesia.com',
  'mintemail.com',
  'moakt.com',
  'mohmal.com',
  'mytemp.email',
  'sharklasers.com',
  'spam4.me',
  'spamgourmet.com',
  'temp-mail.io',
  'temp-mail.org',
  'temp-mail.ru',
  'tempail.com',
  'tempmail.com',
  'tempmail.net',
  'tempmailo.com',
  'throwawaymail.com',
  'trash-mail.com',
  'trashmail.com',
  'trashmail.net',
  'yopmail.com',
  'yopmail.fr',
  'yopmail.net',
]);

export const COMMON_WEAK_PASSWORDS = new Set<string>([
  '12345678',
  '123456789',
  '1234567890',
  '87654321',
  '00000000',
  '11111111',
  '22222222',
  'password',
  'password1',
  'password123',
  'qwerty123',
  'qwertyui',
  'qwertyuiop',
  'admin123',
  'letmein1',
  'welcome1',
  'iloveyou',
  'abc12345',
  'chess123',
  'qazwsxed',
]);

export function isDisposableEmailDomain(email: string): boolean {
  const normalized = email.trim().toLowerCase();
  const atIndex = normalized.lastIndexOf('@');
  if (atIndex <= 0) return false;

  const local = normalized.slice(0, atIndex);
  const domain = normalized.slice(atIndex + 1);

  if (!domain || local.includes('..')) {
    return true;
  }

  // Block excessive '+' subaddressing spam patterns or ultra-long random local parts
  const plusCount = (local.match(/\+/g) || []).length;
  if (plusCount > 1 || local.length > 52) {
    return true;
  }

  if (DISPOSABLE_EMAIL_DOMAINS.has(domain)) {
    return true;
  }

  for (const blocked of DISPOSABLE_EMAIL_DOMAINS) {
    if (domain.endsWith(`.${blocked}`)) {
      return true;
    }
  }

  return false;
}

export function containsSuspiciousUrlOrSpam(name: string): boolean {
  const trimmed = name.trim();
  if (!trimmed) return true;

  // Reject HTML tags, scripts, URLs, domains, telegram handles, or email addresses inside player names
  if (/[<>]/.test(trimmed)) return true;
  if (/(https?:\/\/|ftp:\/\/|www\.|t\.me\/|bit\.ly\/)/i.test(trimmed)) return true;
  if (/[a-z0-9-]{2,}\.(com|ru|net|org|xyz|info|biz|top|click|site|online|club|me|io|su)\b/i.test(trimmed)) {
    return true;
  }
  if (/@/.test(trimmed)) return true;

  // Reject spammy 6+ identical characters in a row
  if (/(.)\1{5,}/u.test(trimmed)) return true;

  return false;
}

export function isWeakCommonPassword(password: string): boolean {
  const lower = password.toLowerCase();
  if (COMMON_WEAK_PASSWORDS.has(lower)) {
    return true;
  }
  // Reject passwords consisting of a single repeated character (e.g. "aaaaaaaa")
  if (/^(.)\1+$/u.test(password)) {
    return true;
  }
  return false;
}

export type Sha256HexFn = (input: string) => Promise<string> | string;

export async function browserSha256Hex(input: string): Promise<string> {
  if (!globalThis.crypto?.subtle) {
    throw new Error('Браузер не поддерживает Web Crypto SHA-256.');
  }
  const bytes = new TextEncoder().encode(input);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function solveProofOfWork(
  nonce: string,
  difficultyPrefix: string,
  sha256Hex: Sha256HexFn = browserSha256Hex,
  maxIterations = 250_000
): Promise<string> {
  if (!nonce || !difficultyPrefix) {
    throw new Error('Некорректные параметры проверки Proof-of-Work.');
  }
  for (let i = 0; i < maxIterations; i += 1) {
    const candidate = i.toString(36);
    const hash = await sha256Hex(`${nonce}:${candidate}`);
    if (hash.startsWith(difficultyPrefix)) {
      return candidate;
    }
  }
  throw new Error('Превышен лимит подбора защитного ключа.');
}

export async function verifyProofOfWork(
  nonce: string,
  solution: string,
  difficultyPrefix: string,
  sha256Hex: Sha256HexFn
): Promise<boolean> {
  if (!nonce || !solution || !difficultyPrefix) return false;
  if (!/^[a-z0-9]{1,32}$/i.test(solution)) return false;
  const hash = await sha256Hex(`${nonce}:${solution}`);
  return hash.startsWith(difficultyPrefix);
}
