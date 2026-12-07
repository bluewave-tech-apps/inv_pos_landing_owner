import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import type { ColumnDef } from '@tanstack/react-table'
import { ExternalLink, Package, Plus } from 'lucide-react'
import { useId, useState } from 'react'
import { toast } from 'sonner'
import { useStaffPermission } from '@/components/blocks/admin-shell'
import { DataTable } from '@/components/blocks/data-table'
import { StatusBadge } from '@/components/blocks/status-badge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import {
  DEFAULT_LOCALE,
  translate,
  translateCategoryName,
  translateProductField,
  translateStatus,
  useI18n,
} from '@/i18n'
import { formatNumber } from '@/lib/format'
import { PERMISSIONS } from '@/lib/permissions'
import { listProductsAdmin, upsertProduct } from '@/server/functions/products'
import type { AdminProductListItem } from '@/server/functions/products.server'
import type { ProductStatus, ProductType } from '@/types/domain'

export const Route = createFileRoute('/_admin/admin/products/')({
  loader: async ({ context }) => {
    const res = await listProductsAdmin()
    return { ...res, locale: context.locale }
  },
  head: ({ loaderData }) => ({
    meta: [{ title: translate(loaderData?.locale ?? DEFAULT_LOCALE, 'admin.products.metaTitle') }],
  }),
  component: AdminProductsPage,
})

function AdminProductsPage() {
  const data = Route.useLoaderData()
  const router = useRouter()
  const { locale, t } = useI18n()
  const canCreate = useStaffPermission(PERMISSIONS.PRODUCTS_CREATE)
  const idPrefix = useId()

  const [createOpen, setCreateOpen] = useState(false)
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [slug, setSlug] = useState('')
  const [shortDescription, setShortDescription] = useState('')
  const [productType, setProductType] = useState<ProductType>('core_app')
  const [categoryId, setCategoryId] = useState(data.categories[0]?.id ?? '')
  const [status, setStatus] = useState<ProductStatus>('draft')
  const [isPublicVisible, setIsPublicVisible] = useState(false)
  const [saving, setSaving] = useState(false)

  async function handleCreateProduct() {
    setSaving(true)
    try {
      const created = await upsertProduct({
        data: {
          categoryId: categoryId || null,
          code,
          name,
          slug: slug || name.toLowerCase().replaceAll(/[^a-z0-9]+/g, '-'),
          shortDescription,
          productType,
          status,
          isPublicVisible,
        },
      })
      toast.success(t('admin.products.toastSaved', { name }))
      setCreateOpen(false)
      setCode('')
      setName('')
      setSlug('')
      setShortDescription('')
      await router.invalidate()
      void created
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('admin.products.toastCreateError'))
    } finally {
      setSaving(false)
    }
  }

  const columns: ColumnDef<AdminProductListItem>[] = [
    {
      accessorKey: 'name',
      header: t('admin.products.colProduct'),
      cell: ({ row }) => (
        <div>
          <p className="text-sm font-medium text-foreground">
            {translateProductField(locale, row.original.code, 'name', row.original.name)}
          </p>
          <p className="font-mono text-xs text-muted-foreground">
            {row.original.code} &middot; /{row.original.slug}
          </p>
        </div>
      ),
    },
    {
      accessorKey: 'productType',
      header: t('admin.products.colType'),
      cell: ({ row }) => (
        <Badge variant="outline" className="font-mono text-xs">
          {row.original.productType}
        </Badge>
      ),
    },
    {
      accessorKey: 'status',
      header: t('admin.products.colStatus'),
      cell: ({ row }) => <StatusBadge status={row.original.status} />,
    },
    {
      accessorKey: 'isPublicVisible',
      header: t('admin.products.colShowcase'),
      cell: ({ row }) =>
        row.original.isPublicVisible ? (
          <Badge variant="secondary">{t('common.units.public')}</Badge>
        ) : (
          <span className="text-xs text-muted-foreground">{t('common.units.hidden')}</span>
        ),
    },
    {
      accessorKey: 'moduleCount',
      header: t('admin.products.colModules'),
      cell: ({ row }) => (
        <span className="text-xs tabular-nums">
          {formatNumber(row.original.moduleCount, locale)}
        </span>
      ),
    },
    {
      accessorKey: 'currentVersionTag',
      header: t('admin.products.colVersion'),
      cell: ({ row }) => (
        <span className="font-mono text-xs text-muted-foreground">
          {row.original.currentVersionTag ?? '—'}
        </span>
      ),
    },
    {
      id: 'actions',
      header: t('admin.products.colManage'),
      cell: ({ row }) => (
        <Button size="sm" variant="outline" asChild>
          <Link to="/admin/products/$productId" params={{ productId: row.original.id }}>
            {t('common.actions.configure')}
            <ExternalLink className="ms-1.5 size-3.5 rtl:-scale-x-100" aria-hidden="true" />
          </Link>
        </Button>
      ),
    },
  ]

  return (
    <div className="space-y-6 text-start">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t('admin.products.title')}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t('admin.products.subtitle')}</p>
        </div>
        {canCreate ? (
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="me-1.5 size-4" aria-hidden="true" />
            {t('admin.products.newProduct')}
          </Button>
        ) : null}
      </div>

      <DataTable
        columns={columns}
        data={data.items}
        searchPlaceholder={t('admin.products.searchPlaceholder')}
      />

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Package className="size-4 text-primary" aria-hidden="true" />
              {t('admin.products.createTitle')}
            </DialogTitle>
            <DialogDescription>{t('admin.products.createDesc')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2 text-start">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-code`} className="text-xs font-medium">
                  {t('admin.products.code')}
                </label>
                <Input
                  id={`${idPrefix}-code`}
                  dir="ltr"
                  placeholder="pos_enterprise"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-slug`} className="text-xs font-medium">
                  {t('admin.products.slug')}
                </label>
                <Input
                  id={`${idPrefix}-slug`}
                  dir="ltr"
                  placeholder="pos-enterprise"
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-1">
              <label htmlFor={`${idPrefix}-product-name`} className="text-xs font-medium">
                {t('admin.products.productName')}
              </label>
              <Input
                id={`${idPrefix}-product-name`}
                placeholder="BlueWave POS Enterprise"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-category`} className="text-xs font-medium">
                  {t('admin.products.category')}
                </label>
                <select
                  id={`${idPrefix}-category`}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                >
                  <option value="">{t('admin.products.uncategorized')}</option>
                  {data.categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {translateCategoryName(locale, c.code, c.name)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-type`} className="text-xs font-medium">
                  {t('admin.products.type')}
                </label>
                <select
                  id={`${idPrefix}-type`}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                  value={productType}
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
              <Textarea
                id={`${idPrefix}-short-desc`}
                rows={2}
                value={shortDescription}
                onChange={(e) => setShortDescription(e.target.value)}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-initial-status`} className="text-xs font-medium">
                  {t('admin.products.initialStatus')}
                </label>
                <select
                  id={`${idPrefix}-initial-status`}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as ProductStatus)}
                >
                  <option value="draft">{translateStatus(locale, 'draft')}</option>
                  <option value="published">{translateStatus(locale, 'published')}</option>
                  <option value="coming_soon">{translateStatus(locale, 'coming_soon')}</option>
                </select>
              </div>
              <label className="mt-6 flex items-center gap-2 text-xs font-medium">
                <input
                  type="checkbox"
                  checked={isPublicVisible}
                  onChange={(e) => setIsPublicVisible(e.target.checked)}
                />
                <span>{t('admin.products.publiclyVisible')}</span>
              </label>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              {t('common.actions.cancel')}
            </Button>
            <Button disabled={saving} onClick={() => void handleCreateProduct()}>
              {saving ? t('common.actions.saving') : t('admin.products.saveProduct')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
