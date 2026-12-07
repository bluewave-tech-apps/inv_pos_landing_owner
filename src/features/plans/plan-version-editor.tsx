import { Layers, Plus, Search, Sliders, Tag, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { translateFeatureField, translateInterval, translateProductField, useI18n } from '@/i18n'
import type { AdminFeatureItem, AdminPublishedProductItem } from '@/server/functions/plans.server'
import type { PlanPricingModel } from '@/server/plans/plan-validation'

export interface PlanVersionDraftValue {
  prices: Array<{
    billingIntervalCode: 'free' | 'trial' | 'monthly' | 'quarterly' | 'annual' | 'custom'
    currencyCode: string
    unitAmount: number
  }>
  products: Array<{
    productId: string
    moduleIds: string[]
  }>
  features: Array<{
    featureId: string
    isEnabled: boolean
    tierValue: string | null
    displayLabel: string | null
  }>
  limits: Array<{
    featureId: string
    limitValue: number | null
    isUnlimited: boolean
  }>
}

interface PlanVersionEditorProps {
  pricingModel: PlanPricingModel
  currencies: Array<{ code: string; name: string }>
  billingIntervals: Array<{ code: string; name: string }>
  publishedProducts: AdminPublishedProductItem[]
  activeFeatures: AdminFeatureItem[]
  value: PlanVersionDraftValue
  onChange: (next: PlanVersionDraftValue) => void
}

type IntervalCode = PlanVersionDraftValue['prices'][number]['billingIntervalCode']

export function PlanVersionEditor({
  pricingModel,
  currencies,
  billingIntervals,
  publishedProducts,
  activeFeatures,
  value,
  onChange,
}: PlanVersionEditorProps) {
  const { locale, t } = useI18n()
  const [featureSearch, setFeatureSearch] = useState('')
  const [showAllFeatures, setShowAllFeatures] = useState(false)

  const selectedProductMap = useMemo(
    () => new Map(value.products.map((p) => [p.productId, new Set(p.moduleIds)])),
    [value.products],
  )

  const selectedFeatureMap = useMemo(
    () => new Map(value.features.map((f) => [f.featureId, f])),
    [value.features],
  )

  const selectedLimitMap = useMemo(
    () => new Map(value.limits.map((l) => [l.featureId, l])),
    [value.limits],
  )

  const duplicatePriceKeys = useMemo(() => {
    const counts = new Map<string, number>()
    for (const pr of value.prices) {
      const key = `${pr.billingIntervalCode}::${pr.currencyCode}`
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
    return new Set(
      Array.from(counts.entries())
        .filter(([, count]) => count > 1)
        .map(([key]) => key),
    )
  }, [value.prices])

  const visibleFeatures = useMemo(() => {
    const q = featureSearch.trim().toLowerCase()
    return activeFeatures.filter((feat) => {
      if (q) {
        const matchesQuery =
          feat.code.toLowerCase().includes(q) || feat.name.toLowerCase().includes(q)
        if (!matchesQuery) return false
      }
      if (showAllFeatures) return true
      const isAlreadySelected =
        selectedFeatureMap.has(feat.id) || selectedLimitMap.has(feat.id)
      if (isAlreadySelected) return true
      return feat.productId === null || selectedProductMap.has(feat.productId)
    })
  }, [
    activeFeatures,
    featureSearch,
    showAllFeatures,
    selectedFeatureMap,
    selectedLimitMap,
    selectedProductMap,
  ])

  function handleAddPriceRow() {
    const used = new Set(value.prices.map((p) => `${p.billingIntervalCode}::${p.currencyCode}`))
    const defaultCurrency = currencies.find((c) => c.code === 'USD')?.code ?? currencies[0]?.code ?? 'USD'
    const candidates = billingIntervals.map((bi) => bi.code as IntervalCode)
    let chosenInterval: IntervalCode = candidates.includes('monthly') ? 'monthly' : (candidates[0] ?? 'monthly')
    let chosenCurrency = defaultCurrency

    outer: for (const cur of currencies) {
      for (const bi of candidates) {
        if (!used.has(`${bi}::${cur.code}`)) {
          chosenInterval = bi
          chosenCurrency = cur.code
          break outer
        }
      }
    }

    onChange({
      ...value,
      prices: [
        ...value.prices,
        {
          billingIntervalCode: chosenInterval,
          currencyCode: chosenCurrency,
          unitAmount: pricingModel === 'free' ? 0 : 99,
        },
      ],
    })
  }

  function handleAddUsdPreset() {
    const existing = new Set(value.prices.map((p) => `${p.billingIntervalCode}::${p.currencyCode}`))
    const additions: PlanVersionDraftValue['prices'] = []
    if (!existing.has('monthly::USD')) {
      additions.push({
        billingIntervalCode: 'monthly',
        currencyCode: 'USD',
        unitAmount: pricingModel === 'free' ? 0 : 99,
      })
    }
    if (!existing.has('annual::USD')) {
      additions.push({
        billingIntervalCode: 'annual',
        currencyCode: 'USD',
        unitAmount: pricingModel === 'free' ? 0 : 990,
      })
    }
    if (additions.length > 0) {
      onChange({ ...value, prices: [...value.prices, ...additions] })
    }
  }

  function handleToggleProduct(prod: AdminPublishedProductItem, checked: boolean) {
    if (checked) {
      const allDefaultModules = prod.modules.map((m) => m.id)
      onChange({
        ...value,
        products: [
          ...value.products.filter((p) => p.productId !== prod.id),
          { productId: prod.id, moduleIds: allDefaultModules },
        ],
      })
    } else {
      onChange({
        ...value,
        products: value.products.filter((p) => p.productId !== prod.id),
      })
    }
  }

  function handleToggleProductModule(
    prod: AdminPublishedProductItem,
    moduleId: string,
    isCore: boolean,
    checked: boolean,
  ) {
    if (isCore) return
    const current = selectedProductMap.get(prod.id) ?? new Set<string>()
    const nextSet = new Set(current)
    if (checked) {
      nextSet.add(moduleId)
    } else {
      nextSet.delete(moduleId)
    }
    for (const m of prod.modules) {
      if (m.isCore) nextSet.add(m.id)
    }
    onChange({
      ...value,
      products: value.products.map((p) =>
        p.productId === prod.id ? { ...p, moduleIds: Array.from(nextSet) } : p,
      ),
    })
  }

  function handleToggleFeatureItem(feat: AdminFeatureItem, checked: boolean) {
    if (feat.valueType === 'numeric_limit' || feat.valueType === 'metered') {
      if (checked) {
        onChange({
          ...value,
          limits: [
            ...value.limits.filter((l) => l.featureId !== feat.id),
            { featureId: feat.id, limitValue: 10, isUnlimited: false },
          ],
        })
      } else {
        onChange({
          ...value,
          limits: value.limits.filter((l) => l.featureId !== feat.id),
        })
      }
      return
    }

    if (checked) {
      onChange({
        ...value,
        features: [
          ...value.features.filter((f) => f.featureId !== feat.id),
          {
            featureId: feat.id,
            isEnabled: true,
            tierValue: feat.valueType === 'tier' ? 'Standard' : null,
            displayLabel: null,
          },
        ],
      })
    } else {
      onChange({
        ...value,
        features: value.features.filter((f) => f.featureId !== feat.id),
      })
    }
  }

  return (
    <div className="space-y-5 text-start">
      {/* 1. Multi-Currency & Interval Pricing Matrix */}
      <div className="space-y-2.5 rounded-lg border border-border bg-muted/20 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Tag className="size-4 text-primary" aria-hidden="true" />
            <span className="text-xs font-semibold">{t('admin.plans.editor.pricingSectionTitle')}</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {currencies.some((c) => c.code === 'USD') ? (
              <Button type="button" size="sm" variant="outline" onClick={handleAddUsdPreset}>
                {t('admin.plans.editor.presetMonthlyAnnual')}
              </Button>
            ) : null}
            <Button type="button" size="sm" variant="outline" onClick={handleAddPriceRow}>
              <Plus className="me-1 size-3.5" aria-hidden="true" />
              {t('admin.plans.editor.addPriceRow')}
            </Button>
          </div>
        </div>

        <p className="text-[11px] text-muted-foreground">
          {pricingModel === 'free'
            ? t('admin.plans.editor.freeModelHint')
            : pricingModel === 'fixed' || pricingModel === 'hybrid'
              ? t('admin.plans.editor.fixedModelHint')
              : t('admin.plans.editor.customModelHint')}
        </p>

        {duplicatePriceKeys.size > 0 ? (
          <p className="text-xs font-medium text-destructive">
            {t('admin.plans.editor.duplicatePriceWarning')}
          </p>
        ) : null}

        <div className="space-y-2">
          {value.prices.map((row, idx) => {
            const isDup = duplicatePriceKeys.has(`${row.billingIntervalCode}::${row.currencyCode}`)
            return (
              <div
                key={`${row.billingIntervalCode}-${row.currencyCode}-${idx}`}
                className={`grid items-center gap-2 rounded-md border bg-background p-2 sm:grid-cols-[1fr_1fr_1fr_auto] ${
                  isDup ? 'border-destructive' : 'border-border'
                }`}
              >
                <select
                  aria-label={t('admin.plans.editor.intervalLabel')}
                  value={row.billingIntervalCode}
                  onChange={(e) => {
                    const next = [...value.prices]
                    next[idx] = { ...row, billingIntervalCode: e.target.value as IntervalCode }
                    onChange({ ...value, prices: next })
                  }}
                  className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                >
                  {billingIntervals.map((bi) => (
                    <option key={bi.code} value={bi.code}>
                      {translateInterval(locale, bi.code, bi.name)}
                    </option>
                  ))}
                </select>

                <select
                  aria-label={t('admin.plans.editor.currencyLabel')}
                  value={row.currencyCode}
                  onChange={(e) => {
                    const next = [...value.prices]
                    next[idx] = { ...row, currencyCode: e.target.value }
                    onChange({ ...value, prices: next })
                  }}
                  className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                >
                  {currencies.map((cur) => (
                    <option key={cur.code} value={cur.code}>
                      {cur.code}
                    </option>
                  ))}
                </select>

                <Input
                  aria-label={t('admin.plans.editor.amountLabel')}
                  type="number"
                  min="0"
                  step="0.01"
                  className="h-8 text-xs tabular-nums"
                  value={String(row.unitAmount)}
                  onChange={(e) => {
                    const next = [...value.prices]
                    next[idx] = { ...row, unitAmount: Number(e.target.value) || 0 }
                    onChange({ ...value, prices: next })
                  }}
                />

                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="size-8 text-muted-foreground hover:text-destructive"
                  onClick={() =>
                    onChange({
                      ...value,
                      prices: value.prices.filter((_, i) => i !== idx),
                    })
                  }
                >
                  <Trash2 className="size-3.5" aria-hidden="true" />
                </Button>
              </div>
            )
          })}
        </div>
      </div>

      {/* 2. Published Products & Selectable Modules */}
      <div className="space-y-2.5 rounded-lg border border-border bg-muted/20 p-3.5">
        <div className="flex items-center gap-2">
          <Layers className="size-4 text-primary" aria-hidden="true" />
          <span className="text-xs font-semibold">{t('admin.plans.editor.productsSectionTitle')}</span>
        </div>
        <p className="text-[11px] text-muted-foreground">
          {t('admin.plans.editor.productsSectionHint')}
        </p>

        {publishedProducts.length === 0 ? (
          <p className="text-xs text-muted-foreground">{t('admin.plans.editor.noPublishedProducts')}</p>
        ) : (
          <div className="space-y-2">
            {publishedProducts.map((prod) => {
              const selectedModules = selectedProductMap.get(prod.id)
              const isSelected = Boolean(selectedModules)
              return (
                <div
                  key={prod.id}
                  className={`rounded-md border p-2.5 transition-colors ${
                    isSelected ? 'border-primary/50 bg-background' : 'border-border bg-background/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <label className="flex cursor-pointer items-center gap-2 text-xs font-medium">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={(e) => handleToggleProduct(prod, e.target.checked)}
                      />
                      <span>{translateProductField(locale, prod.code, 'name', prod.name)}</span>
                      <Badge variant="outline" className="font-mono text-[10px]">
                        {prod.code}
                      </Badge>
                    </label>
                    {isSelected ? (
                      <Badge variant="secondary" className="text-[10px]">
                        {t('admin.plans.editor.modulesSelectedCount', {
                          count: selectedModules?.size ?? 0,
                        })}
                      </Badge>
                    ) : null}
                  </div>

                  {isSelected && prod.modules.length > 0 ? (
                    <div className="mt-2 grid gap-1.5 border-t border-border pt-2 sm:grid-cols-2">
                      {prod.modules.map((mod) => {
                        const checked = mod.isCore || Boolean(selectedModules?.has(mod.id))
                        return (
                          <label
                            key={mod.id}
                            className={`flex items-center justify-between gap-2 rounded border px-2 py-1 text-[11px] ${
                              mod.isCore ? 'bg-muted/40 opacity-90' : 'cursor-pointer hover:bg-muted/30'
                            }`}
                          >
                            <span className="flex items-center gap-1.5">
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={mod.isCore}
                                onChange={(e) =>
                                  handleToggleProductModule(
                                    prod,
                                    mod.id,
                                    mod.isCore,
                                    e.target.checked,
                                  )
                                }
                              />
                              <span>{mod.name}</span>
                            </span>
                            {mod.isCore ? (
                              <Badge variant="outline" className="text-[9px]">
                                {t('admin.plans.coreModuleBadge')}
                              </Badge>
                            ) : null}
                          </label>
                        )
                      })}
                    </div>
                  ) : null}
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* 3. Features & Limits from Features Module */}
      <div className="space-y-2.5 rounded-lg border border-border bg-muted/20 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sliders className="size-4 text-primary" aria-hidden="true" />
            <span className="text-xs font-semibold">
              {t('admin.plans.editor.featuresSectionTitle')}
            </span>
          </div>
          <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-muted-foreground">
            <input
              type="checkbox"
              checked={showAllFeatures}
              onChange={(e) => setShowAllFeatures(e.target.checked)}
            />
            <span>{t('admin.plans.editor.showAllFeatures')}</span>
          </label>
        </div>

        <div className="relative">
          <Search
            className="pointer-events-none absolute top-2 start-2.5 size-3.5 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            className="h-8 ps-8 text-xs"
            placeholder={t('admin.plans.editor.searchFeaturesPlaceholder')}
            value={featureSearch}
            onChange={(e) => setFeatureSearch(e.target.value)}
          />
        </div>

        {visibleFeatures.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            {t('admin.plans.editor.noMatchingFeatures')}
          </p>
        ) : (
          <div className="max-h-64 space-y-1.5 overflow-y-auto pe-1">
            {visibleFeatures.map((feat) => {
              const isLimit = feat.valueType === 'numeric_limit' || feat.valueType === 'metered'
              const featSel = selectedFeatureMap.get(feat.id)
              const limitSel = selectedLimitMap.get(feat.id)
              const isChecked = isLimit ? Boolean(limitSel) : Boolean(featSel)

              return (
                <div
                  key={feat.id}
                  className={`rounded-md border bg-background p-2 text-xs ${
                    isChecked ? 'border-primary/50' : 'border-border'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="flex cursor-pointer items-center gap-2 font-medium">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={(e) => handleToggleFeatureItem(feat, e.target.checked)}
                      />
                      <span>{translateFeatureField(locale, feat.code, 'name', feat.name)}</span>
                      <span className="font-mono text-[10px] text-muted-foreground">
                        {feat.code}
                      </span>
                    </label>
                    <div className="flex items-center gap-1.5">
                      <Badge variant="outline" className="text-[10px]">
                        {feat.valueType}
                      </Badge>
                      <Badge variant="secondary" className="text-[10px]">
                        {feat.productName ?? t('admin.plans.editor.platformWideTag')}
                      </Badge>
                    </div>
                  </div>

                  {isChecked && isLimit && limitSel ? (
                    <div className="mt-2 flex flex-wrap items-center gap-3 border-t border-border pt-2">
                      <label className="flex cursor-pointer items-center gap-1.5 text-[11px]">
                        <input
                          type="checkbox"
                          checked={limitSel.isUnlimited}
                          onChange={(e) => {
                            const unlimited = e.target.checked
                            onChange({
                              ...value,
                              limits: value.limits.map((l) =>
                                l.featureId === feat.id
                                  ? {
                                      ...l,
                                      isUnlimited: unlimited,
                                      limitValue: unlimited ? null : (l.limitValue ?? 10),
                                    }
                                  : l,
                              ),
                            })
                          }}
                        />
                        <span>{t('admin.plans.editor.unlimitedLabel')}</span>
                      </label>
                      {!limitSel.isUnlimited ? (
                        <div className="flex items-center gap-1.5">
                          <Input
                            type="number"
                            min="0"
                            className="h-7 w-28 text-xs tabular-nums"
                            value={String(limitSel.limitValue ?? 0)}
                            onChange={(e) => {
                              const num = Math.max(0, Number(e.target.value) || 0)
                              onChange({
                                ...value,
                                limits: value.limits.map((l) =>
                                  l.featureId === feat.id ? { ...l, limitValue: num } : l,
                                ),
                              })
                            }}
                          />
                          {feat.defaultUnit ? (
                            <span className="text-[11px] text-muted-foreground">
                              {translateFeatureField(locale, feat.code, 'unit', feat.defaultUnit)}
                            </span>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  ) : null}

                  {isChecked && !isLimit && featSel ? (
                    <div className="mt-2 grid gap-2 border-t border-border pt-2 sm:grid-cols-2">
                      {feat.valueType === 'tier' ? (
                        <Input
                          className="h-7 text-xs"
                          placeholder={t('admin.plans.editor.tierValuePlaceholder')}
                          value={featSel.tierValue ?? ''}
                          onChange={(e) => {
                            const val = e.target.value
                            onChange({
                              ...value,
                              features: value.features.map((f) =>
                                f.featureId === feat.id ? { ...f, tierValue: val || null } : f,
                              ),
                            })
                          }}
                        />
                      ) : null}
                      <Input
                        className="h-7 text-xs"
                        placeholder={t('admin.plans.editor.displayLabelPlaceholder')}
                        value={featSel.displayLabel ?? ''}
                        onChange={(e) => {
                          const val = e.target.value
                          onChange({
                            ...value,
                            features: value.features.map((f) =>
                              f.featureId === feat.id ? { ...f, displayLabel: val || null } : f,
                            ),
                          })
                        }}
                      />
                    </div>
                  ) : null}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
