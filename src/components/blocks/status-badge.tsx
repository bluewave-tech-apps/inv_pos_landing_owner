import { Badge } from '@/components/ui/badge'
import { translateStatus, useLocale } from '@/i18n'
import { cn } from '@/lib/utils'

type StatusTone =
  | 'default'
  | 'secondary'
  | 'destructive'
  | 'outline'
  | 'success'
  | 'warning'
  | 'info'

const STATUS_TONE_MAP: Record<string, StatusTone> = {
  active: 'success',
  approved: 'success',
  published: 'success',
  paid: 'success',
  succeeded: 'success',
  completed: 'success',
  resolved: 'success',
  enabled: 'success',

  trial: 'info',
  trialing: 'info',
  onboarding: 'info',
  in_progress: 'info',
  under_review: 'info',
  processing: 'info',
  assigned: 'info',
  coming_soon: 'info',
  open: 'info',

  pending: 'warning',
  past_due: 'warning',
  paused: 'warning',
  partially_paid: 'warning',
  partially_refunded: 'warning',
  waiting_for_customer: 'warning',
  maintenance: 'warning',
  invited: 'warning',

  suspended: 'destructive',
  rejected: 'destructive',
  cancelled: 'destructive',
  failed: 'destructive',
  overdue: 'destructive',
  unpaid: 'destructive',
  uncollectible: 'destructive',
  deactivated: 'destructive',
  discontinued: 'destructive',
  expired: 'destructive',

  draft: 'secondary',
  archived: 'secondary',
  closed: 'secondary',
  void: 'secondary',
  disabled: 'secondary',
}

export interface StatusBadgeProps {
  status: string
  label?: string
  className?: string
}

export function StatusBadge({ status, label, className }: StatusBadgeProps) {
  const locale = useLocale()
  const normalized = status.trim().toLowerCase()
  const variant = STATUS_TONE_MAP[normalized] ?? 'outline'
  const displayLabel = translateStatus(locale, status, label)

  return (
    <Badge
      variant={variant}
      className={cn('gap-1.5', locale === 'en' ? 'capitalize' : undefined, className)}
    >
      <span className="size-1.5 shrink-0 rounded-full bg-current" aria-hidden="true" />
      <span>{displayLabel}</span>
    </Badge>
  )
}
