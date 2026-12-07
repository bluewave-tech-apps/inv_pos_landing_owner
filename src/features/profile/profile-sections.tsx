import { zodResolver } from '@hookform/resolvers/zod'
import { motion } from 'framer-motion'
import {
  Activity,
  CalendarDays,
  Check,
  Circle,
  Clock,
  Copy,
  Eye,
  EyeOff,
  Fingerprint,
  KeyRound,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  Mail,
  Save,
  Search,
  ShieldCheck,
  UserPen,
} from 'lucide-react'
import { useId, useMemo, useState } from 'react'
import { type UseFormRegisterReturn, useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import {
  translate,
  translateModuleName,
  translateRoleName,
  translateStatus,
  useI18n,
} from '@/i18n'
import { evaluatePasswordStrength, getUserInitials, type PasswordStrengthLevel } from '@/lib/avatar'
import { formatDate, formatDateTime, formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'
import { changeMyPassword, updateMyProfileName } from '@/server/functions/auth'
import { useAuthStore } from '@/stores/auth-store'
import type { PlatformSession, ProfileActivityItem } from '@/types/domain'

const fadeUp = {
  initial: { opacity: 0, y: 12 },
  animate: { opacity: 1, y: 0 },
}

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback
}

/* -------------------------------------------------------------------------- */
/*                               Hero Banner                                  */
/* -------------------------------------------------------------------------- */

export function ProfileHeroBanner({ session }: { session: PlatformSession }) {
  const { locale, t } = useI18n()
  const user = session.platformUser
  const initials = getUserInitials(user.fullName, user.email)

  const stats = [
    {
      icon: ShieldCheck,
      label: t('admin.profile.statusLabel'),
      value: translateStatus(locale, user.status),
    },
    {
      icon: Clock,
      label: t('admin.profile.lastLoginLabel'),
      value: user.lastLoginAt
        ? formatDateTime(user.lastLoginAt, locale)
        : t('admin.profile.neverSignedIn'),
    },
    {
      icon: CalendarDays,
      label: t('admin.profile.memberSinceLabel'),
      value: formatDate(user.createdAt ?? null, locale),
    },
    {
      icon: KeyRound,
      label: t('admin.profile.permissionsCountLabel'),
      value: formatNumber(session.permissions.length, locale, 0),
    },
  ]

  return (
    <motion.section
      {...fadeUp}
      transition={{ duration: 0.35, ease: 'easeOut' }}
      className="surface-editorial-dark relative overflow-hidden rounded-xl border border-editorial-border text-start"
    >
      <div
        className="pointer-events-none absolute -top-24 end-[-6rem] size-72 rounded-full bg-primary/20 blur-3xl"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute -bottom-28 start-[-4rem] size-72 rounded-full bg-brand-violet/25 blur-3xl"
        aria-hidden="true"
      />

      <div className="relative flex flex-col gap-6 p-6 sm:flex-row sm:items-center sm:p-8">
        <div className="relative shrink-0">
          <span className="flex size-20 items-center justify-center rounded-full bg-gradient-to-br from-primary to-brand-violet font-mono text-2xl font-semibold text-white shadow-lg ring-4 ring-editorial-border">
            {initials}
          </span>
          <span
            className={cn(
              'absolute end-1 bottom-1 size-4 rounded-full border-2 border-editorial-canvas',
              user.status === 'active' ? 'bg-success' : 'bg-warning',
            )}
            aria-hidden="true"
          />
        </div>

        <div className="min-w-0 flex-1 space-y-2">
          <p className="mono-eyebrow text-primary">{t('admin.profile.heroEyebrow')}</p>
          <h1 className="display-heading truncate text-2xl font-semibold text-editorial-foreground sm:text-3xl">
            {user.fullName}
          </h1>
          <p
            dir="ltr"
            className="flex items-center gap-1.5 text-start font-mono text-xs text-editorial-muted"
          >
            <Mail className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{user.email}</span>
          </p>
          <div className="flex flex-wrap gap-1.5 pt-1">
            {user.roles.map((role) => (
              <span
                key={role.id}
                className="inline-flex items-center gap-1.5 rounded-full border border-editorial-border bg-editorial-surface px-2.5 py-1 text-xs font-medium text-editorial-foreground"
              >
                <ShieldCheck className="size-3.5 text-primary" aria-hidden="true" />
                {translateRoleName(locale, role.code, role.name)}
              </span>
            ))}
          </div>
        </div>
      </div>

      <dl className="relative grid grid-cols-2 border-t border-editorial-border lg:grid-cols-4">
        {stats.map((stat, idx) => {
          const Icon = stat.icon
          return (
            <div
              key={stat.label}
              className={cn(
                'space-y-1 p-4 sm:px-6',
                idx % 2 === 1 && 'border-s border-editorial-border',
                idx >= 2 && 'border-t border-editorial-border lg:border-t-0',
                idx === 2 && 'lg:border-s',
              )}
            >
              <dt className="mono-eyebrow flex items-center gap-1.5 text-[10px] text-editorial-muted">
                <Icon className="size-3" aria-hidden="true" />
                {stat.label}
              </dt>
              <dd className="truncate text-sm font-semibold text-editorial-foreground tabular-nums">
                {stat.value}
              </dd>
            </div>
          )
        })}
      </dl>
    </motion.section>
  )
}

/* -------------------------------------------------------------------------- */
/*                             Identity (Name) Card                           */
/* -------------------------------------------------------------------------- */

interface NameFormValues {
  fullName: string
}

export function ProfileIdentityCard({
  session,
  onMutated,
}: {
  session: PlatformSession
  onMutated: () => void | Promise<void>
}) {
  const { locale, t } = useI18n()
  const fieldId = useId()
  const [copied, setCopied] = useState(false)
  const user = session.platformUser

  const schema = useMemo(
    () =>
      z.object({
        fullName: z
          .string()
          .trim()
          .min(2, translate(locale, 'admin.profile.fullNameMin'))
          .max(120, translate(locale, 'admin.profile.fullNameMax')),
      }),
    [locale],
  )

  const form = useForm<NameFormValues>({
    resolver: zodResolver(schema),
    values: { fullName: user.fullName },
  })

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      const result = await updateMyProfileName({ data: { fullName: values.fullName } })
      useAuthStore.getState().updateUserDetails({ fullName: result.fullName })
      form.reset({ fullName: result.fullName })
      toast.success(t('admin.profile.toastNameUpdated'))
      await onMutated()
    } catch (err) {
      toast.error(errorMessage(err, t('admin.profile.toastNameError')))
    }
  })

  async function copyId() {
    try {
      await navigator.clipboard.writeText(user.id)
      setCopied(true)
      toast.success(t('admin.profile.copiedId'))
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      // Clipboard unavailable — silently ignore
    }
  }

  const lockedFields = [
    { icon: Mail, label: t('admin.profile.emailLabel'), value: user.email, ltr: true },
    { icon: Fingerprint, label: t('admin.profile.userIdLabel'), value: user.id, ltr: true, copy: true },
    {
      icon: ShieldCheck,
      label: t('admin.profile.accountStatusLabel'),
      value: translateStatus(locale, user.status),
      ltr: false,
    },
  ]

  return (
    <motion.div {...fadeUp} transition={{ duration: 0.35, delay: 0.05 }}>
      <Card className="surface-hairline text-start">
        <CardHeader>
          <div className="flex items-center gap-3">
            <span className="flex size-9 items-center justify-center rounded-lg bg-accent text-primary">
              <UserPen className="size-4" aria-hidden="true" />
            </span>
            <div>
              <CardTitle className="text-base">{t('admin.profile.identityTitle')}</CardTitle>
              <CardDescription>{t('admin.profile.identitySubtitle')}</CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          <form onSubmit={onSubmit} noValidate className="space-y-3">
            <div className="space-y-1.5">
              <label htmlFor={`${fieldId}-name`} className="text-sm font-medium text-foreground">
                {t('admin.profile.fullNameLabel')}
              </label>
              <Input
                id={`${fieldId}-name`}
                autoComplete="name"
                placeholder={t('admin.profile.fullNamePlaceholder')}
                aria-invalid={Boolean(form.formState.errors.fullName)}
                {...form.register('fullName')}
              />
              {form.formState.errors.fullName ? (
                <p className="text-xs text-destructive">{form.formState.errors.fullName.message}</p>
              ) : (
                <p className="text-xs text-muted-foreground">{t('admin.profile.fullNameHint')}</p>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={!form.formState.isDirty || form.formState.isSubmitting}
                onClick={() => form.reset({ fullName: user.fullName })}
              >
                {t('admin.profile.resetBtn')}
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={!form.formState.isDirty || form.formState.isSubmitting}
              >
                {form.formState.isSubmitting ? (
                  <Loader2 className="me-1.5 size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Save className="me-1.5 size-4" aria-hidden="true" />
                )}
                {form.formState.isSubmitting
                  ? t('admin.profile.savingName')
                  : t('admin.profile.saveNameBtn')}
              </Button>
            </div>
          </form>

          <div className="rounded-lg border border-dashed bg-muted/50 p-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <p className="mono-eyebrow text-muted-foreground">
                {t('admin.profile.readOnlyHeading')}
              </p>
              <Badge variant="outline" className="gap-1 text-[10px]">
                <Lock className="size-3" aria-hidden="true" />
                {t('admin.profile.lockedBadge')}
              </Badge>
            </div>
            <dl className="space-y-2.5">
              {lockedFields.map((field) => {
                const Icon = field.icon
                return (
                  <div
                    key={field.label}
                    className="flex items-center justify-between gap-3 rounded-md bg-background px-3 py-2"
                  >
                    <dt className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
                      <Icon className="size-3.5" aria-hidden="true" />
                      {field.label}
                    </dt>
                    <dd className="flex min-w-0 items-center gap-1.5">
                      <span
                        dir={field.ltr ? 'ltr' : undefined}
                        className={cn(
                          'truncate text-xs font-medium text-foreground',
                          field.ltr && 'font-mono',
                        )}
                      >
                        {field.value}
                      </span>
                      {field.copy ? (
                        <button
                          type="button"
                          onClick={() => void copyId()}
                          aria-label={t('admin.profile.copyId')}
                          className="shrink-0 rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                        >
                          {copied ? (
                            <Check className="size-3.5 text-success" aria-hidden="true" />
                          ) : (
                            <Copy className="size-3.5" aria-hidden="true" />
                          )}
                        </button>
                      ) : null}
                    </dd>
                  </div>
                )
              })}
            </dl>
            <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
              {t('admin.profile.readOnlyNotice')}
            </p>
          </div>
        </CardContent>
      </Card>
    </motion.div>
  )
}

/* -------------------------------------------------------------------------- */
/*                             Change Password Card                           */
/* -------------------------------------------------------------------------- */

interface PasswordFormValues {
  currentPassword: string
  newPassword: string
  confirmPassword: string
}

const STRENGTH_TONE: Record<PasswordStrengthLevel, string> = {
  empty: 'bg-muted',
  weak: 'bg-destructive',
  fair: 'bg-warning',
  good: 'bg-info',
  strong: 'bg-success',
}

const STRENGTH_TEXT: Record<PasswordStrengthLevel, string> = {
  empty: 'text-muted-foreground',
  weak: 'text-destructive',
  fair: 'text-warning',
  good: 'text-info',
  strong: 'text-success',
}

function PasswordField({
  id,
  label,
  autoComplete,
  error,
  registration,
}: {
  id: string
  label: string
  autoComplete: string
  error?: string
  registration: UseFormRegisterReturn
}) {
  const { t } = useI18n()
  const [visible, setVisible] = useState(false)
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="text-sm font-medium text-foreground">
        {label}
      </label>
      <div className="relative">
        <Input
          id={id}
          type={visible ? 'text' : 'password'}
          dir="ltr"
          autoComplete={autoComplete}
          aria-invalid={Boolean(error)}
          className="pe-10"
          {...registration}
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? t('admin.profile.hidePassword') : t('admin.profile.showPassword')}
          className="absolute end-1.5 top-1/2 -translate-y-1/2 rounded p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          {visible ? (
            <EyeOff className="size-4" aria-hidden="true" />
          ) : (
            <Eye className="size-4" aria-hidden="true" />
          )}
        </button>
      </div>
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </div>
  )
}

export function ChangePasswordCard({ onMutated }: { onMutated: () => void | Promise<void> }) {
  const { locale, t } = useI18n()
  const fieldId = useId()

  const schema = useMemo(
    () =>
      z
        .object({
          currentPassword: z.string().min(1, translate(locale, 'admin.profile.currentPasswordRequired')),
          newPassword: z
            .string()
            .min(8, translate(locale, 'admin.profile.newPasswordMin'))
            .max(128, translate(locale, 'admin.profile.newPasswordMax')),
          confirmPassword: z.string().min(1, translate(locale, 'admin.profile.confirmPasswordRequired')),
        })
        .refine((d) => d.newPassword === d.confirmPassword, {
          message: translate(locale, 'admin.profile.passwordMismatch'),
          path: ['confirmPassword'],
        })
        .refine((d) => d.newPassword !== d.currentPassword, {
          message: translate(locale, 'admin.profile.newPasswordSame'),
          path: ['newPassword'],
        }),
    [locale],
  )

  const form = useForm<PasswordFormValues>({
    resolver: zodResolver(schema),
    defaultValues: { currentPassword: '', newPassword: '', confirmPassword: '' },
  })

  const newPassword = form.watch('newPassword')
  const strength = evaluatePasswordStrength(newPassword ?? '')

  const strengthLabels: Record<PasswordStrengthLevel, string> = {
    empty: t('admin.profile.strengthEmpty'),
    weak: t('admin.profile.strengthWeak'),
    fair: t('admin.profile.strengthFair'),
    good: t('admin.profile.strengthGood'),
    strong: t('admin.profile.strengthStrong'),
  }

  const rules = [
    { ok: strength.checks.minLength, label: t('admin.profile.ruleMinLength') },
    {
      ok: strength.checks.hasLower && strength.checks.hasUpper,
      label: t('admin.profile.ruleMixedCase'),
    },
    { ok: strength.checks.hasNumber, label: t('admin.profile.ruleNumber') },
    { ok: strength.checks.hasSymbol, label: t('admin.profile.ruleSymbol') },
  ]

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      await changeMyPassword({ data: values })
      form.reset({ currentPassword: '', newPassword: '', confirmPassword: '' })
      toast.success(t('admin.profile.toastPasswordUpdated'))
      await onMutated()
    } catch (err) {
      toast.error(errorMessage(err, t('admin.profile.toastPasswordError')))
    }
  })

  const errors = form.formState.errors

  return (
    <motion.div {...fadeUp} transition={{ duration: 0.35, delay: 0.1 }}>
      <Card className="surface-hairline text-start">
        <CardHeader>
          <div className="flex items-center gap-3">
            <span className="flex size-9 items-center justify-center rounded-lg bg-brand-violet-soft text-brand-violet">
              <KeyRound className="size-4" aria-hidden="true" />
            </span>
            <div>
              <CardTitle className="text-base">{t('admin.profile.securityTitle')}</CardTitle>
              <CardDescription>{t('admin.profile.securitySubtitle')}</CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <form onSubmit={onSubmit} noValidate className="space-y-4">
            <PasswordField
              id={`${fieldId}-current`}
              label={t('admin.profile.currentPasswordLabel')}
              autoComplete="current-password"
              error={errors.currentPassword?.message}
              registration={form.register('currentPassword')}
            />

            <div className="space-y-2.5">
              <PasswordField
                id={`${fieldId}-new`}
                label={t('admin.profile.newPasswordLabel')}
                autoComplete="new-password"
                error={errors.newPassword?.message}
                registration={form.register('newPassword')}
              />
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-muted-foreground">{t('admin.profile.strengthLabel')}</span>
                  <span className={cn('font-semibold', STRENGTH_TEXT[strength.level])}>
                    {strengthLabels[strength.level]}
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-1.5" aria-hidden="true">
                  {[1, 2, 3, 4].map((segment) => (
                    <div key={segment} className="h-1.5 overflow-hidden rounded-full bg-muted">
                      <motion.div
                        className={cn('h-full rounded-full', STRENGTH_TONE[strength.level])}
                        initial={false}
                        animate={{ width: strength.score >= segment ? '100%' : '0%' }}
                        transition={{ duration: 0.25, ease: 'easeOut' }}
                      />
                    </div>
                  ))}
                </div>
                <ul className="grid gap-1 sm:grid-cols-2">
                  {rules.map((rule) => (
                    <li
                      key={rule.label}
                      className={cn(
                        'flex items-center gap-1.5 text-xs transition-colors',
                        rule.ok ? 'text-success' : 'text-muted-foreground',
                      )}
                    >
                      {rule.ok ? (
                        <Check className="size-3.5" aria-hidden="true" />
                      ) : (
                        <Circle className="size-3" aria-hidden="true" />
                      )}
                      {rule.label}
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <PasswordField
              id={`${fieldId}-confirm`}
              label={t('admin.profile.confirmPasswordLabel')}
              autoComplete="new-password"
              error={errors.confirmPassword?.message}
              registration={form.register('confirmPassword')}
            />

            <div className="flex flex-col gap-3 border-t pt-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="flex items-start gap-1.5 text-xs leading-relaxed text-muted-foreground">
                <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-success" aria-hidden="true" />
                {t('admin.profile.sessionKeptNotice')}
              </p>
              <Button type="submit" size="sm" disabled={form.formState.isSubmitting} className="shrink-0">
                {form.formState.isSubmitting ? (
                  <Loader2 className="me-1.5 size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Lock className="me-1.5 size-4" aria-hidden="true" />
                )}
                {form.formState.isSubmitting
                  ? t('admin.profile.updatingPassword')
                  : t('admin.profile.updatePasswordBtn')}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </motion.div>
  )
}

/* -------------------------------------------------------------------------- */
/*                         Access & Permissions Card                          */
/* -------------------------------------------------------------------------- */

export function ProfileAccessCard({ session }: { session: PlatformSession }) {
  const { locale, t } = useI18n()
  const [query, setQuery] = useState('')
  const searchId = useId()

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase()
    const map = new Map<string, string[]>()
    for (const code of [...session.permissions].sort()) {
      const moduleCode = code.split('.')[0] ?? 'general'
      const moduleLabel = translateModuleName(locale, moduleCode, moduleCode)
      if (q && !code.toLowerCase().includes(q) && !moduleLabel.toLowerCase().includes(q)) {
        continue
      }
      const list = map.get(moduleCode) ?? []
      list.push(code)
      map.set(moduleCode, list)
    }
    return [...map.entries()].map(([moduleCode, codes]) => ({
      moduleCode,
      label: translateModuleName(locale, moduleCode, moduleCode),
      codes,
    }))
  }, [session.permissions, query, locale])

  return (
    <motion.div {...fadeUp} transition={{ duration: 0.35, delay: 0.08 }}>
      <Card className="surface-hairline text-start">
        <CardHeader>
          <div className="flex items-center gap-3">
            <span className="flex size-9 items-center justify-center rounded-lg bg-success/10 text-success">
              <ShieldCheck className="size-4" aria-hidden="true" />
            </span>
            <div>
              <CardTitle className="text-base">{t('admin.profile.accessTitle')}</CardTitle>
              <CardDescription>{t('admin.profile.accessSubtitle')}</CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="space-y-2">
            <p className="mono-eyebrow text-muted-foreground">
              {t('admin.profile.assignedRolesHeading')}
            </p>
            <div className="space-y-1.5">
              {session.platformUser.roles.map((role) => (
                <div
                  key={role.id}
                  className="flex items-center justify-between gap-2 rounded-md border bg-muted/40 px-3 py-2"
                >
                  <span className="text-sm font-medium">
                    {translateRoleName(locale, role.code, role.name)}
                  </span>
                  <Badge variant="mono" className="text-[10px]">
                    {role.code}
                  </Badge>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="mono-eyebrow text-muted-foreground">
                {t('admin.profile.effectivePermissionsHeading')}
              </p>
              <span className="font-mono text-[11px] text-muted-foreground">
                {t('admin.profile.permissionsTotal', { count: session.permissions.length })}
              </span>
            </div>
            <div className="relative">
              <label htmlFor={searchId} className="sr-only">
                {t('admin.profile.permissionsSearchPlaceholder')}
              </label>
              <Search
                className="pointer-events-none absolute start-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                id={searchId}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('admin.profile.permissionsSearchPlaceholder')}
                className="h-8 ps-8 text-xs"
              />
            </div>
            <div className="max-h-72 space-y-3 overflow-y-auto pe-1">
              {groups.length === 0 ? (
                <p className="py-6 text-center text-xs text-muted-foreground">
                  {t('admin.profile.permissionsEmpty')}
                </p>
              ) : (
                groups.map((group) => (
                  <div key={group.moduleCode} className="space-y-1.5">
                    <p className="text-xs font-semibold text-foreground">{group.label}</p>
                    <div className="flex flex-wrap gap-1">
                      {group.codes.map((code) => (
                        <span
                          key={code}
                          dir="ltr"
                          className="rounded border bg-background px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground"
                        >
                          {code}
                        </span>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </CardContent>
      </Card>
    </motion.div>
  )
}

/* -------------------------------------------------------------------------- */
/*                            Recent Activity Card                            */
/* -------------------------------------------------------------------------- */

function activityPresentation(
  action: string,
  t: ReturnType<typeof useI18n>['t'],
): { icon: typeof Activity; label: string; tone: string } {
  switch (action) {
    case 'auth.login':
      return { icon: LogIn, label: t('admin.profile.actionLogin'), tone: 'bg-success/10 text-success' }
    case 'auth.logout':
      return {
        icon: LogOut,
        label: t('admin.profile.actionLogout'),
        tone: 'bg-muted text-muted-foreground',
      }
    case 'profile.name_updated':
      return { icon: UserPen, label: t('admin.profile.actionNameUpdated'), tone: 'bg-accent text-primary' }
    case 'auth.password_changed':
      return {
        icon: KeyRound,
        label: t('admin.profile.actionPasswordChanged'),
        tone: 'bg-brand-violet-soft text-brand-violet',
      }
    case 'platform_user.invite_activated':
      return {
        icon: ShieldCheck,
        label: t('admin.profile.actionInviteActivated'),
        tone: 'bg-info/10 text-info',
      }
    default:
      return {
        icon: Activity,
        label: t('admin.profile.actionGeneric', { action }),
        tone: 'bg-muted text-muted-foreground',
      }
  }
}

export function ProfileActivityCard({ items }: { items: ProfileActivityItem[] }) {
  const { locale, t } = useI18n()

  return (
    <motion.div {...fadeUp} transition={{ duration: 0.35, delay: 0.12 }}>
      <Card className="surface-hairline text-start">
        <CardHeader>
          <div className="flex items-center gap-3">
            <span className="flex size-9 items-center justify-center rounded-lg bg-info/10 text-info">
              <Activity className="size-4" aria-hidden="true" />
            </span>
            <div>
              <CardTitle className="text-base">{t('admin.profile.activityTitle')}</CardTitle>
              <CardDescription>{t('admin.profile.activitySubtitle')}</CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {items.length === 0 ? (
            <p className="py-6 text-center text-xs text-muted-foreground">
              {t('admin.profile.activityEmpty')}
            </p>
          ) : (
            <ol className="relative space-y-4 border-s ps-5">
              {items.map((item) => {
                const view = activityPresentation(item.action, t)
                const Icon = view.icon
                return (
                  <li key={item.id} className="relative">
                    <span
                      className={cn(
                        'absolute -start-[31px] top-0 flex size-6 items-center justify-center rounded-full ring-4 ring-card',
                        view.tone,
                      )}
                    >
                      <Icon className="size-3" aria-hidden="true" />
                    </span>
                    <p className="text-sm font-medium text-foreground">{view.label}</p>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                      <time dateTime={item.createdAt}>{formatDateTime(item.createdAt, locale)}</time>
                      <span aria-hidden="true">·</span>
                      <span dir="ltr" className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px]">
                        {item.ipAddress ?? t('admin.profile.activityUnknownIp')}
                      </span>
                    </div>
                  </li>
                )
              })}
            </ol>
          )}
        </CardContent>
      </Card>
    </motion.div>
  )
}
