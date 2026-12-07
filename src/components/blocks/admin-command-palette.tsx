import { useRouter } from '@tanstack/react-router'
import { ArrowRight, Globe, Layers, Moon, Search, Sun } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import type { AdminNavSection } from '@/components/blocks/admin-nav-tree'
import { getDomainLabel, MODULE_ICONS } from '@/components/blocks/admin-sidebar'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { translateModuleName, translateScreenTitle, useI18n } from '@/i18n'
import { cn } from '@/lib/utils'
import { useUiStore } from '@/stores/ui-store'
import type { PlatformScreenNavItem } from '@/types/domain'

export interface AdminCommandPaletteProps {
  sections: AdminNavSection[]
}

interface PaletteItem {
  id: string
  label: string
  subtitle: string
  routePath: string
  moduleCode: string
}

export function AdminCommandPalette({ sections }: AdminCommandPaletteProps) {
  const router = useRouter()
  const { locale, t, switchLocale } = useI18n()
  const open = useUiStore((s) => s.commandPaletteOpen)
  const setOpen = useUiStore((s) => s.setCommandPaletteOpen)
  const theme = useUiStore((s) => s.theme)
  const setTheme = useUiStore((s) => s.setTheme)

  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setOpen(!useUiStore.getState().commandPaletteOpen)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [setOpen])

  const items = useMemo<PaletteItem[]>(() => {
    const flat: Array<{ domain: string; screen: PlatformScreenNavItem }> = []
    for (const section of sections) {
      const domainLabel = getDomainLabel(t, section.domainId)
      for (const node of section.nodes) {
        if (node.type === 'leaf') {
          flat.push({ domain: domainLabel, screen: node.screen })
        } else {
          for (const child of node.children) {
            flat.push({ domain: domainLabel, screen: child })
          }
        }
      }
    }

    const q = query.trim().toLowerCase()
    const mapped = flat.map(({ domain, screen }) => {
      const label = translateScreenTitle(locale, screen.code, screen.title)
      const moduleLabel = translateModuleName(locale, screen.moduleCode, screen.moduleName)
      return {
        id: screen.id,
        label,
        subtitle: `${domain} · ${moduleLabel}`,
        routePath: screen.routePath,
        moduleCode: screen.moduleCode,
      }
    })

    if (!q) return mapped
    return mapped.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q) ||
        item.routePath.toLowerCase().includes(q),
    )
  }, [sections, query, locale, t])

  function navigateTo(routePath: string) {
    setOpen(false)
    setQuery('')
    setActiveIndex(0)
    void router.navigate({ to: routePath as never })
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        setActiveIndex(0)
        if (!next) setQuery('')
      }}
    >
      <DialogContent showCloseButton={false} className="gap-0 overflow-hidden p-0 sm:max-w-xl">
        <DialogTitle className="sr-only">{t('admin.shell.quickJump')}</DialogTitle>
        <DialogDescription className="sr-only">
          {t('admin.shell.quickJumpPlaceholder')}
        </DialogDescription>

        <div className="flex items-center border-b px-3.5">
          <Search className="me-2.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setActiveIndex(0)
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                setActiveIndex((prev) => (items.length > 0 ? (prev + 1) % items.length : 0))
              } else if (e.key === 'ArrowUp') {
                e.preventDefault()
                setActiveIndex((prev) =>
                  items.length > 0 ? (prev - 1 + items.length) % items.length : 0,
                )
              } else if (e.key === 'Enter' && items[activeIndex]) {
                e.preventDefault()
                navigateTo(items[activeIndex].routePath)
              }
            }}
            placeholder={t('admin.shell.quickJumpPlaceholder')}
            className="h-12 w-full bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
          />
          <kbd className="hidden rounded border bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground sm:inline-block">
            ESC
          </kbd>
        </div>

        <div className="max-h-80 overflow-y-auto p-2">
          {items.length === 0 ? (
            <p className="py-8 text-center text-xs text-muted-foreground">
              {t('admin.shell.quickJumpEmpty')}
            </p>
          ) : (
            <div className="space-y-0.5">
              {items.map((item, idx) => {
                const Icon = MODULE_ICONS[item.moduleCode] ?? Layers
                const selected = idx === activeIndex
                return (
                  <button
                    key={item.id}
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => navigateTo(item.routePath)}
                    className={cn(
                      'flex w-full items-center justify-between gap-3 rounded-md px-3 py-2 text-start text-sm transition-colors',
                      selected
                        ? 'bg-accent text-accent-foreground'
                        : 'text-foreground hover:bg-muted',
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <Icon
                        className={cn(
                          'size-4 shrink-0',
                          selected ? 'text-primary' : 'text-muted-foreground',
                        )}
                        aria-hidden="true"
                      />
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{item.label}</span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {item.subtitle}
                        </span>
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      <span className="hidden font-mono text-[11px] text-muted-foreground sm:inline">
                        {item.routePath}
                      </span>
                      <ArrowRight
                        className="size-3.5 text-muted-foreground rtl:rotate-180"
                        aria-hidden="true"
                      />
                    </span>
                  </button>
                )
              })}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-muted/50 px-3.5 py-2 text-[11px] text-muted-foreground">
          <span>{t('admin.shell.quickJumpHint')}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              className="inline-flex items-center gap-1 rounded border bg-background px-2 py-0.5 text-[11px] text-foreground hover:bg-accent"
            >
              {theme === 'dark' ? (
                <Sun className="size-3" aria-hidden="true" />
              ) : (
                <Moon className="size-3" aria-hidden="true" />
              )}
              <span>{t('common.theme.label')}</span>
            </button>
            <button
              type="button"
              onClick={() => void switchLocale(locale === 'ar' ? 'en' : 'ar')}
              className="inline-flex items-center gap-1 rounded border bg-background px-2 py-0.5 text-[11px] text-foreground hover:bg-accent"
            >
              <Globe className="size-3" aria-hidden="true" />
              <span>
                {locale === 'ar'
                  ? t('common.language.switchToEn')
                  : t('common.language.switchToAr')}
              </span>
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
