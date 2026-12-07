import { Check, Monitor, Moon, Sun } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useT } from '@/i18n'
import { cn } from '@/lib/utils'
import { type UiTheme, useUiStore } from '@/stores/ui-store'

export interface ThemeSwitcherProps {
  variant?: 'ghost' | 'outline' | 'editorial'
  size?: 'sm' | 'icon'
  className?: string
  showLabel?: boolean
}

export function ThemeSwitcher({
  variant = 'outline',
  size = 'sm',
  className,
  showLabel = false,
}: ThemeSwitcherProps) {
  const t = useT()
  const theme = useUiStore((s) => s.theme)
  const setTheme = useUiStore((s) => s.setTheme)

  const buttonVariant = variant === 'editorial' ? 'ghost' : variant
  const ActiveIcon = theme === 'dark' ? Moon : theme === 'system' ? Monitor : Sun

  const options: Array<{ value: UiTheme; label: string; icon: typeof Sun }> = [
    { value: 'light', label: t('common.theme.light'), icon: Sun },
    { value: 'dark', label: t('common.theme.dark'), icon: Moon },
    { value: 'system', label: t('common.theme.system'), icon: Monitor },
  ]

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant={buttonVariant}
          size={size}
          aria-label={t('common.theme.ariaToggle')}
          data-testid="theme-switcher"
          className={cn(
            'gap-1.5 font-medium',
            variant === 'editorial' &&
              'border border-editorial-border bg-editorial-surface/80 text-editorial-foreground hover:bg-editorial-card hover:text-editorial-foreground',
            className,
          )}
        >
          <ActiveIcon className="size-3.5 shrink-0" aria-hidden="true" />
          {showLabel ? (
            <span className="text-xs">
              {theme === 'dark'
                ? t('common.theme.dark')
                : theme === 'system'
                  ? t('common.theme.system')
                  : t('common.theme.light')}
            </span>
          ) : null}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-40">
        {options.map((opt) => {
          const Icon = opt.icon
          const selected = theme === opt.value
          return (
            <DropdownMenuItem
              key={opt.value}
              onClick={() => setTheme(opt.value)}
              className="flex items-center justify-between"
            >
              <span className="flex items-center gap-2">
                <Icon className="size-3.5 text-muted-foreground" aria-hidden="true" />
                <span>{opt.label}</span>
              </span>
              {selected ? <Check className="size-3.5 text-primary" aria-hidden="true" /> : null}
            </DropdownMenuItem>
          )
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
