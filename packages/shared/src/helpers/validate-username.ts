import { MAX_USER_NAME_LENGTH } from '../statics';

const USERNAME_MIN_LENGTH = 2;
const USERNAME_MAX_LENGTH = MAX_USER_NAME_LENGTH;

const CONTROL_OR_INVISIBLE_REGEX =
  /[\p{Cc}\p{Cf}\u034F\u180E\u2800\u3164\uFFA0]/u;

const EXCESSIVE_WHITESPACE_REGEX = /\s{2,}/;

const RESERVED_USERNAMES = new Set([
  'deleted',
  'system',
  'everyone',
  'here',
  'channel',
  'admin',
  'administrator',
  'moderator',
  'sharkord'
]);

type TValidateUsernameResult =
  { valid: true; normalized: string } | { valid: false; reason: string };

const validateUsername = (username: string): TValidateUsernameResult => {
  if (CONTROL_OR_INVISIBLE_REGEX.test(username)) {
    return {
      valid: false,
      reason: 'Username contains invalid or invisible characters'
    };
  }

  const normalized = username.trim();

  if (normalized.length < USERNAME_MIN_LENGTH) {
    return {
      valid: false,
      reason: `Username must be at least ${USERNAME_MIN_LENGTH} characters`
    };
  }

  if (normalized.length > USERNAME_MAX_LENGTH) {
    return {
      valid: false,
      reason: `Username must be at most ${USERNAME_MAX_LENGTH} characters`
    };
  }

  if (EXCESSIVE_WHITESPACE_REGEX.test(normalized)) {
    return {
      valid: false,
      reason: 'Username cannot contain consecutive whitespace'
    };
  }

  const canonical = normalized.replace(/^@+/, '').toLowerCase();

  if (RESERVED_USERNAMES.has(canonical)) {
    return {
      valid: false,
      reason: 'This username is reserved'
    };
  }

  return {
    valid: true,
    normalized
  };
};

export { USERNAME_MAX_LENGTH, USERNAME_MIN_LENGTH, validateUsername };
