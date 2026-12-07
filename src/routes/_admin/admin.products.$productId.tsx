import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import { ArrowLeft, Plus, Save } from 'lucide-react'
import { useId, useState } from 'react'
import { toast } from 'sonner'
import { useStaffPermission } from '@/components/blocks/admin-shell'
import { StatusBadge } from '@/components/blocks/status-badge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import {
  DEFAULT_LOCALE,
  translate,
  translateProductField,
  translateProductModuleField,
  translateStatus,
  useI18n,
} from '@/i18n'
import { formatDateTime } from '@/lib/format'
import { PERMISSIONS } from '@/lib/permissions'
import {
  changeProductStatus,
  getProductAdmin,
  manageProductMediaAndVersions,
  upsertProduct,
  upsertProductModule,
} from '@/server/functions/products'
import type { ProductStatus, ProductType } from '@/types/domain'

export const Route = createFileRoute('/_admin/admin/products/$productId')({
  loader: async ({ params, context }) => {
    const product = await getProductAdmin({ data: params.productId })
    return { product, locale: context.locale }
  },
  head: ({ loaderData }) => ({
    meta: [
      {
        title: translate(loaderData?.locale ?? DEFAULT_LOCALE, 'admin.products.detailMetaTitle', {
          name: loaderData?.product.name ?? 'Product',
        }),
      },
    ],
  }),
  component: ProductDetailPage,
})

function ProductDetailPage() {
  const { product } = Route.useLoaderData()
  const router = useRouter()
  const { locale, t } = useI18n()
  const canUpdate = useStaffPermission(PERMISSIONS.PRODUCTS_UPDATE)
  const idPrefix = useId()

  const [name, setName] = useState(product.name)
  const [shortDescription, setShortDescription] = useState(product.shortDescription)
  const [detailedDescription, setDetailedDescription] = useState(product.detailedDescription ?? '')
  const [productType, setProductType] = useState<ProductType>(product.productType)
  const [isFeatured, setIsFeatured] = useState(product.isFeatured)
  const [isPublicVisible, setIsPublicVisible] = useState(product.isPublicVisible)
  const [nextStatus, setNextStatus] = useState<ProductStatus>(product.status)
  const [statusReason, setStatusReason] = useState('')

  const [modCode, setModCode] = useState('')
  const [modName, setModName] = useState('')
  const [modDesc, setModDesc] = useState('')
  const [modCore, setModCore] = useState(true)

  const [versionTag, setVersionTag] = useState('')
  const [releaseNotes, setReleaseNotes] = useState('')
  const [saving, setSaving] = useState(false)

  async function handleSaveProduct(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    try {
      await upsertProduct({
        data: {
          productId: product.id,
          categoryId: product.categoryId,
          code: product.code,
          name,
          slug: product.slug,
          shortDescription,
          detailedDescription: detailedDescription || null,
          productType,
          status: product.status,
          isPublicVisible,
          isFeatured,
          displayOrder: product.displayOrder,
        },
      })
      toast.success(t('admin.products.toastDetailSaved'))
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('admin.products.toastDetailError'))
    } finally {
      setSaving(false)
    }
  }

  async function handleStatusChange() {
    setSaving(true)
    try {
      await changeProductStatus({
        data: {
          productId: product.id,
          toStatus: nextStatus,
          isPublicVisible: nextStatus === 'published' || nextStatus === 'coming_soon',
          reason: statusReason,
        },
      })
      toast.success(
        t('admin.products.toastStatusChanged', { status: translateStatus(locale, nextStatus) }),
      )
      setStatusReason('')
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('admin.products.toastStatusError'))
    } finally {
      setSaving(false)
    }
  }

  async function handleAddModule() {
    if (!modCode.trim() || !modName.trim()) return
    setSaving(true)
    try {
      await upsertProductModule({
        data: {
          productId: product.id,
          code: modCode,
          name: modName,
          description: modDesc || null,
          isCore: modCore,
        },
      })
      toast.success(t('admin.products.toastModuleSaved'))
      setModCode('')
      setModName('')
      setModDesc('')
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('admin.products.toastModuleError'))
    } finally {
      setSaving(false)
    }
  }

  async function handleAddVersion() {
    if (!versionTag.trim()) return
    setSaving(true)
    try {
      await manageProductMediaAndVersions({
        data: {
          kind: 'version',
          productId: product.id,
          versionTag,
          releaseNotes: releaseNotes || null,
          isCurrent: true,
        },
      })
      toast.success(t('admin.products.toastVersionAdded', { tag: versionTag }))
      setVersionTag('')
      setReleaseNotes('')
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('admin.products.toastVersionError'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-6 text-start">
      <div className="space-y-1">
        <Link
          to="/admin/products"
          className="inline-flex items-center text-xs font-medium text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="me-1 size-3.5 rtl:rotate-180" aria-hidden="true" />
          {t('admin.products.backToCatalog')}
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">
            {translateProductField(locale, product.code, 'name', product.name)}
          </h1>
          <StatusBadge status={product.status} />
          <Badge variant="outline" className="font-mono text-xs">
            {product.code}
          </Badge>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="surface-hairline lg:col-span-7">
          <CardHeader>
            <CardTitle className="text-base">{t('admin.products.catalogConfigTitle')}</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={(e) => void handleSaveProduct(e)} className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label htmlFor={`${idPrefix}-product-name`} className="text-xs font-medium">
                    {t('admin.products.productName')}
                  </label>
                  <Input
                    id={`${idPrefix}-product-name`}
                    value={name}
                    disabled={!canUpdate}
                    onChange={(e) => setName(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor={`${idPrefix}-classification`} className="text-xs font-medium">
                    {t('admin.products.classification')}
                  </label>
                  <select
                    id={`${idPrefix}-classification`}
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                    value={productType}
                    disabled={!canUpdate}
                    onChange={(e) => setProductType(e.target.value as ProductType)}
                  >
                    <option value="core_app">core_app</option>
                    <option value="integrated_suite">integrated_suite</option>
                    <option value="shipping_platform">shipping_platform</option>
                    <option value="addon_service">addon_service</option>
                  </select>
                </div>
              </div>
              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-short-desc`} className="text-xs font-medium">
                  {t('admin.products.shortDesc')}
                </label>
                <Input
                  id={`${idPrefix}-short-desc`}
                  value={shortDescription}
                  disabled={!canUpdate}
                  onChange={(e) => setShortDescription(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-detailed-overview`} className="text-xs font-medium">
                  {t('admin.products.detailedOverview')}
                </label>
                <Textarea
                  id={`${idPrefix}-detailed-overview`}
                  rows={3}
                  value={detailedDescription}
                  disabled={!canUpdate}
                  onChange={(e) => setDetailedDescription(e.target.value)}
                />
              </div>
              <div className="flex flex-wrap gap-6">
                <label className="flex items-center gap-2 text-xs font-medium">
                  <input
                    type="checkbox"
                    checked={isPublicVisible}
                    disabled={!canUpdate}
                    onChange={(e) => setIsPublicVisible(e.target.checked)}
                  />
                  <span>{t('admin.products.publiclyVisible')}</span>
                </label>
                <label className="flex items-center gap-2 text-xs font-medium">
                  <input
                    type="checkbox"
                    checked={isFeatured}
                    disabled={!canUpdate}
                    onChange={(e) => setIsFeatured(e.target.checked)}
                  />
                  <span>{t('admin.products.featuredHomepage')}</span>
                </label>
              </div>
              {canUpdate ? (
                <Button type="submit" disabled={saving}>
                  <Save className="me-1.5 size-4" aria-hidden="true" />
                  {t('common.actions.saveChanges')}
                </Button>
              ) : null}
            </form>
          </CardContent>
        </Card>

        <Card className="surface-hairline lg:col-span-5">
          <CardHeader>
            <CardTitle className="text-base">{t('admin.products.lifecycleTitle')}</CardTitle>
            <CardDescription>{t('admin.products.lifecycleDesc')}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <select
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
              value={nextStatus}
              disabled={!canUpdate}
              onChange={(e) => setNextStatus(e.target.value as ProductStatus)}
            >
              <option value="draft">{translateStatus(locale, 'draft')}</option>
              <option value="published">{translateStatus(locale, 'published')}</option>
              <option value="coming_soon">{translateStatus(locale, 'coming_soon')}</option>
              <option value="maintenance">{translateStatus(locale, 'maintenance')}</option>
              <option value="discontinued">{translateStatus(locale, 'discontinued')}</option>
            </select>
            <Input
              placeholder={t('admin.products.statusReasonPlaceholder')}
              value={statusReason}
              disabled={!canUpdate}
              onChange={(e) => setStatusReason(e.target.value)}
            />
            {canUpdate ? (
              <Button
                size="sm"
                disabled={saving || statusReason.trim().length < 2}
                onClick={() => void handleStatusChange()}
              >
                {t('admin.products.updateStatus')}
              </Button>
            ) : null}

            <div className="space-y-2 border-t pt-3">
              {product.statusHistory.slice(0, 5).map((h) => (
                <div key={h.id} className="text-xs text-muted-foreground">
                  <span className="font-semibold text-foreground">
                    {h.fromStatus ? `${translateStatus(locale, h.fromStatus)} → ` : ''}
                    {translateStatus(locale, h.toStatus)}
                  </span>{' '}
                  &middot; {formatDateTime(h.createdAt, undefined, locale)}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="surface-hairline">
          <CardHeader>
            <CardTitle className="text-base">
              {t('admin.products.modulesTitle', { count: product.modules.length })}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {canUpdate ? (
              <div className="grid gap-2 rounded-lg border bg-muted/30 p-3 sm:grid-cols-2">
                <Input
                  dir="ltr"
                  placeholder={t('admin.products.modCodePlaceholder')}
                  value={modCode}
                  onChange={(e) => setModCode(e.target.value)}
                />
                <Input
                  placeholder={t('admin.products.modNamePlaceholder')}
                  value={modName}
                  onChange={(e) => setModName(e.target.value)}
                />
                <Input
                  placeholder={t('admin.products.modDescPlaceholder')}
                  value={modDesc}
                  onChange={(e) => setModDesc(e.target.value)}
                />
                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-1.5 text-xs">
                    <input
                      type="checkbox"
                      checked={modCore}
                      onChange={(e) => setModCore(e.target.checked)}
                    />
                    <span>{t('admin.products.coreModule')}</span>
                  </label>
                  <Button size="sm" disabled={saving} onClick={() => void handleAddModule()}>
                    <Plus className="me-1 size-3.5" aria-hidden="true" />
                    {t('common.actions.save')}
                  </Button>
                </div>
              </div>
            ) : null}
            <div className="space-y-2">
              {product.modules.map((m) => (
                <div key={m.id} className="flex items-center justify-between rounded-md border p-3">
                  <div>
                    <p className="text-sm font-medium">
                      {translateProductModuleField(locale, m.code, 'name', m.name)}
                    </p>
                    <p className="font-mono text-xs text-muted-foreground">{m.code}</p>
                  </div>
                  <Badge variant={m.isCore ? 'secondary' : 'outline'}>
                    {m.isCore ? t('admin.products.core') : t('admin.products.optional')}
                  </Badge>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card className="surface-hairline">
          <CardHeader>
            <CardTitle className="text-base">
              {t('admin.products.versionsTitle', { count: product.versions.length })}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {canUpdate ? (
              <div className="space-y-2 rounded-lg border bg-muted/30 p-3">
                <div className="flex gap-2">
                  <Input
                    dir="ltr"
                    placeholder="v2.4.0"
                    value={versionTag}
                    onChange={(e) => setVersionTag(e.target.value)}
                  />
                  <Button size="sm" disabled={saving} onClick={() => void handleAddVersion()}>
                    {t('admin.products.publishRelease')}
                  </Button>
                </div>
                <Input
                  placeholder={t('admin.products.releaseNotesPlaceholder')}
                  value={releaseNotes}
                  onChange={(e) => setReleaseNotes(e.target.value)}
                />
              </div>
            ) : null}
            <div className="space-y-2">
              {product.versions.map((v) => (
                <div key={v.id} className="flex items-center justify-between rounded-md border p-3">
                  <div>
                    <p className="font-mono text-xs font-semibold">{v.versionTag}</p>
                    {v.releaseNotes ? (
                      <p className="text-xs text-muted-foreground">{v.releaseNotes}</p>
                    ) : null}
                  </div>
                  {v.isCurrent ? (
                    <Badge variant="secondary">{t('admin.products.current')}</Badge>
                  ) : null}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
