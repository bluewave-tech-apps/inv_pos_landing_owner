import { useState } from 'react'
import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import type { ColumnDef } from '@tanstack/react-table'
import { ExternalLink, Package, Plus } from 'lucide-react'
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
import { PERMISSIONS } from '@/lib/permissions'
import { listProductsAdmin, upsertProduct } from '@/server/functions/products'
import type { AdminProductListItem } from '@/server/functions/products.server'
import type { ProductStatus, ProductType } from '@/types/domain'

export const Route = createFileRoute('/_admin/admin/products/')({
  loader: () => listProductsAdmin(),
  head: () => ({
    meta: [{ title: 'Product Catalog | BlueWave Control Plane' }],
  }),
  component: AdminProductsPage,
})

function AdminProductsPage() {
  const data = Route.useLoaderData()
  const router = useRouter()
  const canCreate = useStaffPermission(PERMISSIONS.PRODUCTS_CREATE)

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
      toast.success(`Product ${name} saved.`)
      setCreateOpen(false)
      setCode('')
      setName('')
      setSlug('')
      setShortDescription('')
      await router.invalidate()
      void created
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to create product.')
    } finally {
      setSaving(false)
    }
  }

  const columns: ColumnDef<AdminProductListItem>[] = [
    {
      accessorKey: 'name',
      header: 'Product',
      cell: ({ row }) => (
        <div>
          <p className="text-sm font-medium text-foreground">{row.original.name}</p>
          <p className="font-mono text-xs text-muted-foreground">
            {row.original.code} &middot; /{row.original.slug}
          </p>
        </div>
      ),
    },
    {
      accessorKey: 'productType',
      header: 'Type',
      cell: ({ row }) => (
        <Badge variant="outline" className="font-mono text-xs">
          {row.original.productType}
        </Badge>
      ),
    },
    {
      accessorKey: 'status',
      header: 'Status',
      cell: ({ row }) => <StatusBadge status={row.original.status} />,
    },
    {
      accessorKey: 'isPublicVisible',
      header: 'Public Showcase',
      cell: ({ row }) =>
        row.original.isPublicVisible ? (
          <Badge variant="secondary">Public</Badge>
        ) : (
          <span className="text-xs text-muted-foreground">Hidden</span>
        ),
    },
    {
      accessorKey: 'moduleCount',
      header: 'Modules',
      cell: ({ row }) => <span className="text-xs tabular-nums">{row.original.moduleCount}</span>,
    },
    {
      accessorKey: 'currentVersionTag',
      header: 'Version',
      cell: ({ row }) => (
        <span className="font-mono text-xs text-muted-foreground">
          {row.original.currentVersionTag ?? '—'}
        </span>
      ),
    },
    {
      id: 'actions',
      header: 'Manage',
      cell: ({ row }) => (
        <Button size="sm" variant="outline" asChild>
          <Link to="/admin/products/$productId" params={{ productId: row.original.id }}>
            Configure
            <ExternalLink className="ms-1.5 size-3.5" aria-hidden="true" />
          </Link>
        </Button>
      ),
    },
  ]

  return (
    <div className="space-y-6 text-start">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Product Catalog</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Govern SaaS products, modules, release versions, media, and public showcase visibility.
          </p>
        </div>
        {canCreate ? (
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="me-1.5 size-4" aria-hidden="true" />
            New Product
          </Button>
        ) : null}
      </div>

      <DataTable
        columns={columns}
        data={data.items}
        searchPlaceholder="Search product name, code, or slug..."
      />

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Package className="size-4 text-primary" aria-hidden="true" />
              Create SaaS Product
            </DialogTitle>
            <DialogDescription>
              Draft products stay hidden from public views until explicitly published.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2 text-start">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-xs font-medium">Code</label>
                <Input
                  placeholder="pos_enterprise"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Slug</label>
                <Input
                  placeholder="pos-enterprise"
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Product Name</label>
              <Input
                placeholder="BlueWave POS Enterprise"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-xs font-medium">Category</label>
                <select
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                >
                  <option value="">Uncategorized</option>
                  {data.categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Type</label>
                <select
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
              <label className="text-xs font-medium">Short Description</label>
              <Textarea
                rows={2}
                value={shortDescription}
                onChange={(e) => setShortDescription(e.target.value)}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-xs font-medium">Initial Status</label>
                <select
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as ProductStatus)}
                >
                  <option value="draft">draft</option>
                  <option value="published">published</option>
                  <option value="coming_soon">coming_soon</option>
                </select>
              </div>
              <label className="mt-6 flex items-center gap-2 text-xs font-medium">
                <input
                  type="checkbox"
                  checked={isPublicVisible}
                  onChange={(e) => setIsPublicVisible(e.target.checked)}
                />
                <span>Publicly visible</span>
              </label>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button disabled={saving} onClick={() => void handleCreateProduct()}>
              {saving ? 'Saving...' : 'Save Product'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
