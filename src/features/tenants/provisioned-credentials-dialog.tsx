import { Copy, KeyRound } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useI18n } from '@/i18n'

export interface ProvisionedCredentialsData {
  tenantCode: string
  tenantSchemaName: string
  employeeNumber: string
  email: string
  temporaryPassword: string
}

export function ProvisionedCredentialsDialog({
  credentials,
  onClose,
}: {
  credentials: ProvisionedCredentialsData | null
  onClose: () => void
}) {
  const { t } = useI18n()

  async function copyText(label: string, value: string) {
    try {
      await navigator.clipboard.writeText(value)
      toast.success(t('common.errors.copied', { label }))
    } catch {
      toast.error(t('common.errors.copyFailed', { label }))
    }
  }

  return (
    <Dialog
      open={Boolean(credentials)}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <KeyRound className="size-5 text-primary" aria-hidden="true" />
            {t('admin.registrations.credsModalTitle')}
          </DialogTitle>
          <DialogDescription>{t('admin.registrations.credsModalDesc')}</DialogDescription>
        </DialogHeader>
        {credentials ? (
          <div className="space-y-3 py-2 text-start text-sm">
            <div className="grid grid-cols-2 gap-3 rounded-lg border bg-muted/40 p-3">
              <div>
                <p className="text-xs text-muted-foreground">
                  {t('admin.registrations.tenantCode')}
                </p>
                <p className="font-mono font-semibold">{credentials.tenantCode}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">
                  {t('admin.registrations.employeeNumber')}
                </p>
                <p className="font-mono font-semibold">{credentials.employeeNumber}</p>
              </div>
              <div className="col-span-2">
                <p className="text-xs text-muted-foreground">
                  {t('admin.registrations.tenantSchemaName')}
                </p>
                <p className="font-mono text-xs font-semibold" dir="ltr">
                  {credentials.tenantSchemaName}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 rounded-lg border bg-background p-3">
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground">
                  {t('admin.registrations.loginEmail')}
                </p>
                <p className="truncate font-mono font-medium">{credentials.email}</p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  void copyText(t('admin.registrations.loginEmail'), credentials.email)
                }
              >
                <Copy className="me-1 size-3.5" aria-hidden="true" />
                {t('common.actions.copy')}
              </Button>
            </div>

            <div className="flex items-center justify-between gap-2 rounded-lg border border-primary/40 bg-accent/30 p-3">
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground">
                  {t('admin.registrations.tempPassword')}
                </p>
                <p className="truncate font-mono font-semibold text-foreground">
                  {credentials.temporaryPassword}
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  void copyText(
                    t('admin.registrations.tempPassword'),
                    credentials.temporaryPassword,
                  )
                }
              >
                <Copy className="me-1 size-3.5" aria-hidden="true" />
                {t('common.actions.copy')}
              </Button>
            </div>
          </div>
        ) : null}
        <DialogFooter>
          {credentials ? (
            <Button
              type="button"
              variant="outline"
              onClick={() =>
                void copyText(
                  t('admin.registrations.credsModalTitle'),
                  t('admin.registrations.copyAllCreds', {
                    tenantCode: credentials.tenantCode,
                    tenantSchemaName: credentials.tenantSchemaName,
                    employeeNumber: credentials.employeeNumber,
                    email: credentials.email,
                    password: credentials.temporaryPassword,
                  }),
                )
              }
            >
              <Copy className="me-1.5 size-4" aria-hidden="true" />
              {t('common.actions.copyAll')}
            </Button>
          ) : null}
          <Button type="button" onClick={onClose}>
            {t('common.actions.done')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
