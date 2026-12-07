export type PasswordStrengthLevel = 'empty' | 'weak' | 'fair' | 'good' | 'strong'

export interface PasswordStrengthChecks {
  minLength: boolean
  hasLower: boolean
  hasUpper: boolean
  hasNumber: boolean
  hasSymbol: boolean
}

export interface PasswordStrengthResult {
  score: 0 | 1 | 2 | 3 | 4
  level: PasswordStrengthLevel
  checks: PasswordStrengthChecks
}

/**
 * Extracts 1-2 character display initials from a full name or email address.
 * Handles Unicode / Arabic names safely using code-point iteration.
 */
export function getUserInitials(fullName: string | null | undefined, email?: string | null): string {
  const trimmedName = (fullName ?? '').trim()
  if (trimmedName.length > 0) {
    const parts = trimmedName.split(/\s+/).filter(Boolean)
    if (parts.length >= 2) {
      const first = Array.from(parts[0] ?? '')[0] ?? ''
      const last = Array.from(parts[parts.length - 1] ?? '')[0] ?? ''
      const combined = `${first}${last}`.toLocaleUpperCase()
      if (combined.length > 0) return combined
    }
    const chars = Array.from(parts[0] ?? '').slice(0, 2).join('')
    if (chars.length > 0) return chars.toLocaleUpperCase()
  }

  const localPart = (email ?? '').trim().split('@')[0] ?? ''
  if (localPart.length > 0) {
    return Array.from(localPart).slice(0, 2).join('').toLocaleUpperCase()
  }

  return 'BW'
}

/**
 * Evaluates password complexity for the profile change-password strength meter.
 */
export function evaluatePasswordStrength(password: string): PasswordStrengthResult {
  const checks: PasswordStrengthChecks = {
    minLength: password.length >= 8,
    hasLower: /[a-z]/.test(password),
    hasUpper: /[A-Z]/.test(password),
    hasNumber: /\d/.test(password),
    hasSymbol: /[^A-Za-z0-9]/.test(password),
  }

  if (password.length === 0) {
    return { score: 0, level: 'empty', checks }
  }

  let raw =
    Number(checks.minLength) +
    Number(checks.hasLower && checks.hasUpper) +
    Number(checks.hasNumber) +
    Number(checks.hasSymbol)

  if (password.length >= 12 && raw >= 3) {
    raw = Math.min(4, raw + 1)
  }

  const clamped = (!checks.minLength ? Math.min(1, Math.max(1, raw)) : Math.max(1, Math.min(4, raw))) as
    | 1
    | 2
    | 3
    | 4

  const levelMap: Record<1 | 2 | 3 | 4, PasswordStrengthLevel> = {
    1: 'weak',
    2: 'fair',
    3: 'good',
    4: 'strong',
  }

  return {
    score: clamped,
    level: levelMap[clamped],
    checks,
  }
}
