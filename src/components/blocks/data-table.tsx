import {
  type ColumnDef,
  type ColumnFiltersState,
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  type SortingState,
  useReactTable,
  type VisibilityState,
} from '@tanstack/react-table'
import { ArrowUpDown, ChevronLeft, ChevronRight, Columns3, Rows3, Search } from 'lucide-react'
import * as React from 'react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { useT } from '@/i18n'
import { useUiStore } from '@/stores/ui-store'
import { EmptyState } from './empty-state'

const SKELETON_ROW_KEYS = ['sk-row-1', 'sk-row-2', 'sk-row-3', 'sk-row-4', 'sk-row-5'] as const

export interface DataTableProps<TData, TValue> {
  columns: ColumnDef<TData, TValue>[]
  data: TData[]
  searchKey?: string
  searchPlaceholder?: string
  isLoading?: boolean
  emptyTitle?: string
  emptyDescription?: string
  pageSize?: number
  toolbarExtra?: React.ReactNode
}

export function DataTable<TData, TValue>({
  columns,
  data,
  searchKey,
  searchPlaceholder,
  isLoading = false,
  emptyTitle,
  emptyDescription,
  pageSize = 10,
  toolbarExtra,
}: DataTableProps<TData, TValue>) {
  const t = useT()
  const tableDensity = useUiStore((s) => s.tableDensity)
  const setTableDensity = useUiStore((s) => s.setTableDensity)

  const resolvedSearchPlaceholder = searchPlaceholder ?? t('common.table.filterPlaceholder')
  const resolvedEmptyTitle = emptyTitle ?? t('common.table.emptyTitle')
  const resolvedEmptyDescription = emptyDescription ?? t('common.table.emptyDescription')
  const [sorting, setSorting] = React.useState<SortingState>([])
  const [columnFilters, setColumnFilters] = React.useState<ColumnFiltersState>([])
  const [columnVisibility, setColumnVisibility] = React.useState<VisibilityState>({})
  const [globalFilter, setGlobalFilter] = React.useState('')

  const table = useReactTable({
    data,
    columns,
    state: {
      sorting,
      columnFilters,
      columnVisibility,
      globalFilter,
    },
    initialState: {
      pagination: {
        pageSize,
      },
    },
    onSortingChange: setSorting,
    onColumnFiltersChange: setColumnFilters,
    onColumnVisibilityChange: setColumnVisibility,
    onGlobalFilterChange: setGlobalFilter,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
  })

  const searchColumn = searchKey ? table.getColumn(searchKey) : undefined
  const searchValue = searchColumn
    ? ((searchColumn.getFilterValue() as string) ?? '')
    : globalFilter

  return (
    <div data-slot="data-table" className="space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-sm">
          <Search
            className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            value={searchValue}
            onChange={(event) => {
              const value = event.target.value
              if (searchColumn) {
                searchColumn.setFilterValue(value)
              } else {
                setGlobalFilter(value)
              }
            }}
            placeholder={resolvedSearchPlaceholder}
            className="ps-9"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {toolbarExtra}
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label={t('common.table.densityAria')}
            onClick={() =>
              setTableDensity(tableDensity === 'comfortable' ? 'compact' : 'comfortable')
            }
            className="gap-1.5 text-xs"
          >
            <Rows3 className="size-3.5 text-muted-foreground" aria-hidden="true" />
            <span className="hidden sm:inline">
              {tableDensity === 'compact'
                ? t('common.table.compact')
                : t('common.table.comfortable')}
            </span>
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="outline" size="sm">
                <Columns3 className="size-4" aria-hidden="true" />
                {t('common.actions.columns')}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {table
                .getAllColumns()
                .filter((column) => column.getCanHide())
                .map((column) => (
                  <DropdownMenuCheckboxItem
                    key={column.id}
                    className="capitalize"
                    checked={column.getIsVisible()}
                    onCheckedChange={(value) => column.toggleVisibility(Boolean(value))}
                  >
                    {column.id.replace(/_/g, ' ')}
                  </DropdownMenuCheckboxItem>
                ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <div className="overflow-hidden rounded-lg border bg-card shadow-[0_1px_2px_0_rgb(11_11_11/0.04)]">
        <Table density={tableDensity}>
          <TableHeader>
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow key={headerGroup.id}>
                {headerGroup.headers.map((header) => (
                  <TableHead key={header.id}>
                    {header.isPlaceholder ? null : header.column.getCanSort() ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="-ms-2 h-7 px-2 text-xs font-semibold tracking-wider uppercase"
                        onClick={() =>
                          header.column.toggleSorting(header.column.getIsSorted() === 'asc')
                        }
                      >
                        {flexRender(header.column.columnDef.header, header.getContext())}
                        <ArrowUpDown
                          className="ms-1.5 size-3.5 text-muted-foreground"
                          aria-hidden="true"
                        />
                      </Button>
                    ) : (
                      flexRender(header.column.columnDef.header, header.getContext())
                    )}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {isLoading ? (
              SKELETON_ROW_KEYS.map((rowKey) => (
                <TableRow key={rowKey}>
                  {table.getAllLeafColumns().map((column) => (
                    <TableCell key={`${rowKey}-${column.id}`}>
                      <Skeleton className="h-5 w-full max-w-36" />
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : table.getRowModel().rows.length > 0 ? (
              table.getRowModel().rows.map((row) => (
                <TableRow key={row.id} data-state={row.getIsSelected() && 'selected'}>
                  {row.getVisibleCells().map((cell) => (
                    <TableCell key={cell.id}>
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : (
              <TableRow>
                <TableCell colSpan={columns.length} className="p-6">
                  <EmptyState
                    title={resolvedEmptyTitle}
                    description={resolvedEmptyDescription}
                    className="border-0 bg-transparent py-8"
                  />
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      <div className="flex flex-col items-start justify-between gap-2 text-xs text-muted-foreground sm:flex-row sm:items-center">
        <div className="font-mono tabular-nums">
          {t('common.table.pageOf', {
            page: table.getState().pagination.pageIndex + 1,
            totalPages: Math.max(1, table.getPageCount()),
          })}{' '}
          · {table.getFilteredRowModel().rows.length}
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => table.previousPage()}
            disabled={!table.getCanPreviousPage()}
          >
            <ChevronLeft className="size-4 rtl:rotate-180" aria-hidden="true" />
            {t('common.actions.previous')}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => table.nextPage()}
            disabled={!table.getCanNextPage()}
          >
            {t('common.actions.next')}
            <ChevronRight className="size-4 rtl:rotate-180" aria-hidden="true" />
          </Button>
        </div>
      </div>
    </div>
  )
}
