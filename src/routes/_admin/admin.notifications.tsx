import { createFileRoute, useRouter } from '@tanstack/react-router'
import { Bell, CheckCheck, Mail } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { usePlatformSession } from '@/components/blocks/admin-shell'
import { StatusBadge } from '@/components/blocks/status-badge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useRealtimeNotifications } from '@/features/notifications/use-realtime-notifications'
import { DEFAULT_LOCALE, translate, translateStatus, useI18n } from '@/i18n'
import { formatDateTime } from '@/lib/format'
import { listMyNotifications, markNotificationRead } from '@/server/functions/notifications'

export const Route = createFileRoute('/_admin/admin/notifications')({
  loader: async ({ context }) => {
    const res = await listMyNotifications()
    return { ...res, locale: context.locale }
  },
  head: ({ loaderData }) => ({
    meta: [
      { title: translate(loaderData?.locale ?? DEFAULT_LOCALE, 'admin.notifications.metaTitle') },
    ],
  }),
  component: AdminNotificationsPage,
})

function AdminNotificationsPage() {
  const data = Route.useLoaderData()
  const router = useRouter()
  const session = usePlatformSession()
  const { locale, t } = useI18n()
  useRealtimeNotifications(session.platformUser.id)

  const [busy, setBusy] = useState(false)

  async function handleMarkRead(target: string) {
    setBusy(true)
    try {
      await markNotificationRead({ data: target })
      toast.success(
        target === 'ALL'
          ? t('admin.notifications.toastMarkedAll')
          : t('admin.notifications.toastMarkedOne'),
      )
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('admin.notifications.toastError'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-6 text-start">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {t('admin.notifications.title')}
          </h1>
          <p className="text-sm text-muted-foreground">
            {t('admin.notifications.subtitle', { count: data.unreadCount })}
          </p>
        </div>
        {data.unreadCount > 0 ? (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => handleMarkRead('ALL')}>
            <CheckCheck className="me-1.5 size-4" aria-hidden="true" />
            {t('admin.notifications.markAllRead')}
          </Button>
        ) : null}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-3 lg:col-span-2">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <Bell className="size-4 text-primary" aria-hidden="true" />
            {t('admin.notifications.myInbox')}
          </h2>
          {data.inbox.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
              {t('admin.notifications.emptyInbox')}
            </div>
          ) : (
            data.inbox.map((item) => (
              <div
                key={item.recipientRowId}
                className={`flex items-start justify-between gap-4 rounded-lg border p-4 text-sm ${
                  item.readAt ? 'border-border bg-card' : 'border-primary/40 bg-primary/5'
                }`}
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <p className="font-semibold">{item.title}</p>
                    <Badge variant="outline" className="text-[11px] capitalize">
                      {translateStatus(locale, item.severity)}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">{item.body}</p>
                  <p className="text-[11px] text-muted-foreground tabular-nums">
                    {formatDateTime(item.createdAt, locale)}
                  </p>
                </div>
                {!item.readAt ? (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => handleMarkRead(item.recipientRowId)}
                  >
                    {t('admin.notifications.markRead')}
                  </Button>
                ) : (
                  <Badge variant="secondary" className="text-[11px]">
                    {t('admin.notifications.readBadge')}
                  </Badge>
                )}
              </div>
            ))
          )}
        </div>

        <div className="space-y-4">
          <div className="space-y-2 rounded-lg border border-border bg-card p-4 text-xs">
            <h2 className="flex items-center gap-1.5 text-sm font-semibold">
              <Mail className="size-4 text-primary" aria-hidden="true" />
              {t('admin.notifications.activeTemplates', { count: data.templates.length })}
            </h2>
            {data.templates.map((tpl) => (
              <div key={tpl.id} className="border-t border-border pt-2">
                <p className="font-medium">{tpl.name}</p>
                <p className="font-mono text-muted-foreground">
                  {tpl.eventType} &middot; [{tpl.defaultChannels.join(', ')}]
                </p>
              </div>
            ))}
          </div>

          <div className="space-y-2 rounded-lg border border-border bg-card p-4 text-xs">
            <h2 className="text-sm font-semibold">{t('admin.notifications.recentLogs')}</h2>
            {data.deliveryLogs.length === 0 ? (
              <p className="text-muted-foreground">{t('admin.notifications.noLogs')}</p>
            ) : (
              data.deliveryLogs.slice(0, 12).map((log) => (
                <div key={log.id} className="flex items-center justify-between py-1">
                  <span className="font-mono">{log.channelCode}</span>
                  <StatusBadge status={log.status} />
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
