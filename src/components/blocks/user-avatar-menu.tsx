import { Link } from '@tanstack/react-router'
import { ExternalLink, LayoutDashboard, LogOut, UserCircle } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { translateRoleName, useI18n } from '@/i18n'
import { getUserInitials } from '@/lib/avatar'
import { cn } from '@/lib/utils'
import { logoutPlatformUser } from '@/server/functions/auth'
import { useAuthStore } from '@/stores/auth-store'
import type { PlatformSession } from '@/types/domain'

export interface UserAvatarMenuProps {
  session: PlatformSession
  variant: 'admin' | 'editorial'
}

export async function signOutStaff(redirectTo: string): Promise<void> {
  await logoutPlatformUser().catch(() => {})
  useAuthStore.getState().clearSession()
  window.location.assign(redirectTo)
}

export function UserAvatarMenu({ session, variant }: UserAvatarMenuProps) {
  const { locale, t } = useI18n()
  const user = session.platformUser
  const initials = getUserInitials(user.fullName, user.email)
  const isEditorial = variant === 'editorial'

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant={isEditorial ? 'ghost' : 'outline'}
          size="sm"
          aria-label={t('public.nav.staffMenuAria')}
          className={cn(
            'h-8 gap-2',
            isEditorial
              ? 'rounded-full border border-editorial-border bg-editorial-surface ps-1 pe-2.5 text-editorial-foreground hover:bg-editorial-card hover:text-editorial-foreground'
              : 'px-2 sm:px-2.5',
          )}
        >
          <span
            className={cn(
              'flex items-center justify-center rounded-full font-mono font-semibold',
              isEditorial
                ? 'size-6 bg-primary text-[10px] text-white'
                : 'size-5 bg-primary/15 text-[10px] text-primary',
            )}
          >
            {initials}
          </span>
          <span className="hidden max-w-36 truncate text-xs font-medium sm:inline">
            {user.fullName}
          </span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel className="space-y-1">
          <div className="flex items-center gap-2.5">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary font-mono text-xs font-semibold text-white">
              {initials}
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">{user.fullName}</p>
              <p dir="ltr" className="truncate text-start text-xs font-normal text-muted-foreground">
                {user.email}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-1 pt-1.5">
            {user.roles.map((role) => (
              <Badge key={role.id} variant="mono" className="text-[10px]">
                {translateRoleName(locale, role.code, role.name)}
              </Badge>
            ))}
          </div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {isEditorial ? (
          <DropdownMenuItem asChild>
            <Link to="/admin">
              <LayoutDashboard className="me-2 size-4" aria-hidden="true" />
              {t('public.nav.controlPlane')}
            </Link>
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem asChild>
          <Link to="/admin/profile">
            <UserCircle className="me-2 size-4" aria-hidden="true" />
            {t('admin.shell.myProfile')}
          </Link>
        </DropdownMenuItem>
        {!isEditorial ? (
          <DropdownMenuItem asChild className="sm:hidden">
            <Link to="/">
              <ExternalLink className="me-2 size-4 rtl:-scale-x-100" aria-hidden="true" />
              {t('admin.shell.publicSite')}
            </Link>
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          className="text-destructive focus:text-destructive"
          onClick={() => void signOutStaff(isEditorial ? '/' : '/auth/login')}
        >
          <LogOut className="me-2 size-4" aria-hidden="true" />
          {t('admin.shell.signOut')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
