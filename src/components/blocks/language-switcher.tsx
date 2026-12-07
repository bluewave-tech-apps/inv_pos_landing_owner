import { Globe } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useI18n } from '@/i18n/context'
import { cn } from '@/lib/utils'

export interface LanguageSwitcherProps {
  variant?: 'ghost' | 'outline' | 'editorial'
  size?: 'sm' | 'default'
  className?: string
}

export function LanguageSwitcher({
  variant = 'outline',
  size = 'sm',
  className,
}: LanguageSwitcherProps) {
  const { locale, t, switchLocale } = useI18n()
  const nextLocale = locale === 'ar' ? 'en' : 'ar'
  const label = locale === 'ar' ? t('common.language.switchToEn') : t('common.language.switchToAr')
  const ariaLabel = locale === 'ar' ? t('common.language.ariaToEn') : t('common.language.ariaToAr')

  const buttonVariant = variant === 'editorial' ? 'ghost' : variant

  return (
    <Button
      type="button"
      variant={buttonVariant}
      size={size}
      onClick={() => void switchLocale(nextLocale)}
      aria-label={ariaLabel}
      data-testid="language-switcher"
      className={cn(
        'gap-1.5 font-medium',
        variant === 'editorial' &&
          'border border-editorial-border bg-editorial-surface/80 text-editorial-foreground hover:bg-editorial-card hover:text-editorial-foreground',
        className,
      )}
    >
      <Globe className="size-3.5 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </Button>
  )
}
