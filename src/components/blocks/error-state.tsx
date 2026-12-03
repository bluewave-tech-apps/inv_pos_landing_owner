import type { ReactNode } from 'react'
import { AlertTriangle, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useT } from '@/i18n'
import { cn } from '@/lib/utils'

export interface ErrorStateProps {
  title?: string
  description?: string
  onRetry?: () => void
  action?: ReactNode
  className?: string
}

export function ErrorState({
  title,
  description,
  onRetry,
  action,
  className,
}: ErrorStateProps) {
  const t = useT()
  const resolvedTitle = title ?? t('common.errors.somethingWentWrong')
  const resolvedDescription = description ?? t('common.errors.unexpectedLoadError')

  return (
    <div
      data-slot="error-state"
      role="alert"
      className={cn(
        'flex flex-col items-center justify-center rounded-xl border border-destructive/25 bg-destructive/5 px-6 py-12 text-center',
        className,
      )}
    >
      <div className="mb-3 flex size-11 items-center justify-center rounded-full border border-destructive/20 bg-background text-destructive shadow-xs">
        <AlertTriangle className="size-5" aria-hidden="true" />
      </div>
      <h3 className="text-sm font-semibold text-foreground">{resolvedTitle}</h3>
      <p className="mt-1 max-w-md text-sm text-muted-foreground">{resolvedDescription}</p>
      <div className="mt-4 flex items-center gap-2">
        {onRetry ? (
          <Button type="button" variant="outline" size="sm" onClick={onRetry}>
            <RotateCcw className="size-4" aria-hidden="true" />
            {t('common.actions.tryAgain')}
          </Button>
        ) : null}
        {action}
      </div>
    </div>
  )
}
