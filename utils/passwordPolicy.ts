export const PASSWORD_MIN_LENGTH = 6;
export const PASSWORD_MAX_LENGTH = 128;

export interface PasswordRuleChecks {
  startsWithUpper: boolean;
  hasNumber: boolean;
  hasSpecial: boolean;
  minLength: boolean;
  isValid: boolean;
}

export function getPasswordChecks(password: string): PasswordRuleChecks {
  const value = typeof password === 'string' ? password : '';
  const startsWithUpper = /^[A-Z]/.test(value);
  const hasNumber = /\d/.test(value);
  const hasSpecial = /[^A-Za-z0-9\s]/.test(value);
  const minLength = value.length >= PASSWORD_MIN_LENGTH;
  return {
    startsWithUpper,
    hasNumber,
    hasSpecial,
    minLength,
    isValid: startsWithUpper && hasNumber && hasSpecial && minLength,
  };
}

export function validateStrongPassword(
  password: string,
  lang: 'sw' | 'en' = 'sw'
): { valid: boolean; error?: string; checks: PasswordRuleChecks } {
  const value = typeof password === 'string' ? password : '';
  const checks = getPasswordChecks(value);

  if (value.length > PASSWORD_MAX_LENGTH) {
    return {
      valid: false,
      checks,
      error:
        lang === 'sw'
          ? `Neno la siri lisizidi herufi ${PASSWORD_MAX_LENGTH}.`
          : `Password must not exceed ${PASSWORD_MAX_LENGTH} characters.`,
    };
  }

  if (!checks.startsWithUpper) {
    return {
      valid: false,
      checks,
      error:
        lang === 'sw'
          ? 'Neno la siri lazima lianze na herufi kubwa (A-Z), mfano: Nexus@2026.'
          : 'Password must start with a capital letter (A-Z), e.g., Nexus@2026.',
    };
  }

  if (!checks.hasNumber) {
    return {
      valid: false,
      checks,
      error:
        lang === 'sw'
          ? 'Neno la siri lazima liwe na angalau namba moja (0-9).'
          : 'Password must include at least one number (0-9).',
    };
  }

  if (!checks.hasSpecial) {
    return {
      valid: false,
      checks,
      error:
        lang === 'sw'
          ? 'Neno la siri lazima liwe na angalau alama maalum moja (mfano: @, #, $, %, !, *).'
          : 'Password must include at least one special character (e.g., @, #, $, %, !, *).',
    };
  }

  if (!checks.minLength) {
    return {
      valid: false,
      checks,
      error:
        lang === 'sw'
          ? `Neno la siri lazima liwe na angalau herufi ${PASSWORD_MIN_LENGTH}.`
          : `Password must be at least ${PASSWORD_MIN_LENGTH} characters long.`,
    };
  }

  return { valid: true, checks };
}
