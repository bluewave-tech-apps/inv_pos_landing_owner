import type { ReactNode } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

export interface StatCardProps {
  title: string
  value: string | number
  subtitle?: string
  trend?: {
    label: string
    positive?: boolean
  }
  icon?: ReactNode
  loading?: boolean
  className?: string
}

export function StatCard({
  title,
  value,
  subtitle,
  trend,
  icon,
  loading = false,
  className,
}: StatCardProps) {
  return (
    <Card className={cn('gap-3 py-5', className)}>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 px-5 pb-0">
        <CardTitle className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
          {title}
        </CardTitle>
        {icon ? <div className="text-muted-foreground">{icon}</div> : null}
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
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                {trend ? (
                  <span
                    className={cn(
                      'font-medium tabular-nums',
                      trend.positive ? 'text-success' : 'text-destructive',
                    )}
                  >
                    {trend.label}
                  </span>
                ) : null}
                {subtitle ? <span>{subtitle}</span> : null}
              </div>
            ) : null}
          </>
        )}
      </CardContent>
    </Card>
  )
}
