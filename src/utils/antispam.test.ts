import crypto from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  containsSuspiciousUrlOrSpam,
  isDisposableEmailDomain,
  isWeakCommonPassword,
  solveProofOfWork,
  verifyProofOfWork,
} from './antispam';

function nodeSha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

test('detects disposable and abusive email addresses while allowing legitimate ones', () => {
  assert.equal(isDisposableEmailDomain('bot@mailinator.com'), true);
  assert.equal(isDisposableEmailDomain('spam@sub.yopmail.com'), true);
  assert.equal(isDisposableEmailDomain('test@10minutemail.com'), true);
  assert.equal(isDisposableEmailDomain('a+b+c@gmail.com'), true);
  assert.equal(isDisposableEmailDomain('aleksandr@yandex.ru'), false);
  assert.equal(isDisposableEmailDomain('kasparov@gmail.com'), false);
});

test('detects spam URLs, HTML tags, and repeated garbage in player names', () => {
  assert.equal(containsSuspiciousUrlOrSpam('Купить https://spam.example'), true);
  assert.equal(containsSuspiciousUrlOrSpam('promo casino.ru'), true);
  assert.equal(containsSuspiciousUrlOrSpam('<script>alert(1)</script>'), true);
  assert.equal(containsSuspiciousUrlOrSpam('Ааааааааа'), true);
  assert.equal(containsSuspiciousUrlOrSpam('Михаил Таль'), false);
  assert.equal(containsSuspiciousUrlOrSpam('Анна-Мария'), false);
});

test('flags common weak passwords', () => {
  assert.equal(isWeakCommonPassword('12345678'), true);
  assert.equal(isWeakCommonPassword('Password123'), true);
  assert.equal(isWeakCommonPassword('aaaaaaaa'), true);
  assert.equal(isWeakCommonPassword('SicilianN@jdorf96!'), false);
});

test('solves and verifies SHA-256 Proof-of-Work challenge', async () => {
  const nonce = 'testnonce20261210';
  const prefix = '000';
  const solution = await solveProofOfWork(nonce, prefix, nodeSha256Hex);

  assert.equal(await verifyProofOfWork(nonce, solution, prefix, nodeSha256Hex), true);
  assert.equal(await verifyProofOfWork(nonce, 'badsolution', prefix, nodeSha256Hex), false);
  assert.equal(await verifyProofOfWork('othernonce', solution, prefix, nodeSha256Hex), false);
});
