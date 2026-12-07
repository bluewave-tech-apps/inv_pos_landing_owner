import type { ReactNode } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

export type StatCardAccent =
  | 'coral'
  | 'violet'
  | 'success'
  | 'warning'
  | 'destructive'
  | 'info'
  | 'neutral'

const ACCENT_BAR_MAP: Record<StatCardAccent, string> = {
  coral: 'before:bg-primary',
  violet: 'before:bg-brand-violet',
  success: 'before:bg-success',
  warning: 'before:bg-warning',
  destructive: 'before:bg-destructive',
  info: 'before:bg-info',
  neutral: 'before:bg-border',
}

const ACCENT_ICON_MAP: Record<StatCardAccent, string> = {
  coral: 'bg-accent text-primary',
  violet: 'bg-brand-violet-soft text-brand-violet',
  success: 'bg-success/12 text-success',
  warning: 'bg-warning/12 text-warning',
  destructive: 'bg-destructive/12 text-destructive',
  info: 'bg-info/12 text-info',
  neutral: 'bg-muted text-muted-foreground',
}

export interface StatCardProps {
  title: string
  value: string | number
  subtitle?: string
  trend?: {
    label: string
    positive?: boolean
  }
  icon?: ReactNode
  accent?: StatCardAccent
  loading?: boolean
  className?: string
}

export function StatCard({
  title,
  value,
  subtitle,
  trend,
  icon,
  accent = 'neutral',
  loading = false,
  className,
}: StatCardProps) {
  return (
    <Card
      className={cn(
        'relative gap-3 overflow-hidden py-4 before:absolute before:inset-x-0 before:top-0 before:h-[2px]',
        ACCENT_BAR_MAP[accent],
        className,
      )}
    >
      <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 px-5 pb-0">
        <CardTitle className="mono-eyebrow text-muted-foreground">{title}</CardTitle>
        {icon ? (
          <div
            className={cn(
              'flex size-7 shrink-0 items-center justify-center rounded-md',
              ACCENT_ICON_MAP[accent],
            )}
          >
            {icon}
          </div>
        ) : null}
      </CardHeader>
      <CardContent className="px-5">
        {loading ? (
          <div className="space-y-2">
            <Skeleton className="h-7 w-28" />
            <Skeleton className="h-4 w-36" />
          </div>
        ) : (
          <>
            <div className="text-2xl font-semibold tracking-tight text-foreground tabular-nums">
              {value}
            </div>
            {subtitle || trend ? (
              <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                {trend ? (
                  <span
                    className={cn(
                      'inline-flex items-center rounded px-1.5 py-0.5 font-mono text-[11px] font-medium tabular-nums',
                      trend.positive
                        ? 'bg-success/12 text-success'
                        : 'bg-destructive/12 text-destructive',
                    )}
                  >
                    {trend.label}
                  </span>
                ) : null}
                {subtitle ? <span className="leading-snug">{subtitle}</span> : null}
              </div>
            ) : null}
          </>
        )}
      </CardContent>
    </Card>
  )
}
