import { describe, expect, test } from 'bun:test';
import {
  USERNAME_MAX_LENGTH,
  USERNAME_MIN_LENGTH,
  validateUsername
} from '../validate-username';

describe('validateUsername', () => {
  test('accepts valid ASCII, spaces, underscores, hyphens, dots, and trims outer whitespace', () => {
    expect(validateUsername('  Alice  ')).toEqual({
      valid: true,
      normalized: 'Alice'
    });
    expect(validateUsername('Test_User-1.2')).toEqual({
      valid: true,
      normalized: 'Test_User-1.2'
    });
    expect(validateUsername('Test Owner')).toEqual({
      valid: true,
      normalized: 'Test Owner'
    });
  });

  test('accepts valid international Unicode usernames', () => {
    expect(validateUsername('ğüşöçıİ')).toEqual({
      valid: true,
      normalized: 'ğüşöçıİ'
    });
    expect(validateUsername('田中太郎')).toEqual({
      valid: true,
      normalized: '田中太郎'
    });
    expect(validateUsername('Пользователь')).toEqual({
      valid: true,
      normalized: 'Пользователь'
    });
  });

  test('rejects usernames shorter than USERNAME_MIN_LENGTH after trimming', () => {
    const tooShort = validateUsername(' a ');
    expect(tooShort.valid).toBe(false);
    if (!tooShort.valid) {
      expect(tooShort.reason).toContain(String(USERNAME_MIN_LENGTH));
    }

    expect(validateUsername('   ').valid).toBe(false);
  });

  test('rejects usernames longer than USERNAME_MAX_LENGTH after trimming', () => {
    expect(USERNAME_MAX_LENGTH).toBe(24);

    const exactMax = validateUsername('a'.repeat(USERNAME_MAX_LENGTH));
    expect(exactMax).toEqual({
      valid: true,
      normalized: 'a'.repeat(USERNAME_MAX_LENGTH)
    });

    const tooLong = validateUsername('a'.repeat(USERNAME_MAX_LENGTH + 1));
    expect(tooLong.valid).toBe(false);
    if (!tooLong.valid) {
      expect(tooLong.reason).toContain(String(USERNAME_MAX_LENGTH));
    }
  });

  test('rejects ASCII and C1 control characters', () => {
    expect(validateUsername('alice\u0000bob').valid).toBe(false);
    expect(validateUsername('alice\nbob').valid).toBe(false);
    expect(validateUsername('alice\u007Fbob').valid).toBe(false);
    expect(validateUsername('alice\u0085bob').valid).toBe(false);
  });

  test('rejects zero-width and invisible format characters', () => {
    expect(validateUsername('ali\u200Bce').valid).toBe(false);
    expect(validateUsername('ali\u200Fce').valid).toBe(false);
    expect(validateUsername('ali\u202Ece').valid).toBe(false);
    expect(validateUsername('ali\u2060ce').valid).toBe(false);
    expect(validateUsername('\uFEFFalice').valid).toBe(false);
    expect(validateUsername('ad\u00ADmin').valid).toBe(false);
    expect(validateUsername('sy\u061Cstem').valid).toBe(false);
    expect(validateUsername('ali\u034Fce').valid).toBe(false);
    expect(validateUsername('ali\u180Ece').valid).toBe(false);
    expect(validateUsername('ali\u2800ce').valid).toBe(false);
    expect(validateUsername('ali\u3164ce').valid).toBe(false);
    expect(validateUsername('ali\uFFA0ce').valid).toBe(false);
  });

  test('rejects consecutive excessive whitespace', () => {
    expect(validateUsername('Alice  Bob').valid).toBe(false);
  });

  test('rejects reserved system names case-insensitively and with @ prefix', () => {
    const reserved = [
      'deleted',
      'system',
      'everyone',
      'here',
      'channel',
      'admin',
      'administrator',
      'moderator',
      'sharkord'
    ];

    for (const name of reserved) {
      expect(validateUsername(name).valid).toBe(false);
      expect(validateUsername(name.toUpperCase()).valid).toBe(false);
      expect(validateUsername(`@${name}`).valid).toBe(false);
    }
  });
});
