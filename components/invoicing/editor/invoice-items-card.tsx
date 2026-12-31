'use client'

import { Loader2, Plus, RefreshCw, RotateCcw, Trash2, Undo2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { formatMoney, type CalcFrom } from '@/lib/invoicing/calc'
import { COMMON_VAT_RATES, VAT_RATES, EXEMPTION_PRESETS, getVatRate, isOssRate, ossRateCode } from '@/lib/invoicing/vat'
import { CURRENCIES } from '@/lib/invoicing/nbu'
import { CatalogPicker } from '@/components/invoicing/catalog-picker'
import { FT_UI } from '@/lib/invoicing/foreign-trade-country'
import { s } from '@/components/invoicing/editor/invoice-editor-model'
import { FieldError, fieldProps } from './field-error'
import type { InvoiceEditorState } from './use-invoice-editor'

export function InvoiceItemsCard({ a }: { a: InvoiceEditorState }) {
  const {
    products,
    departments,
    items,
    setItems,
    before,
    rateLoading,
    f,
    setF,
    set,
    ossMode,
    ossC,
    newItem,
    isCorrection,
    isAdvance,
    isFinal,
    calc,
    calcBefore,
    usesZw,
    updateItem,
    resetItems,
    zeroAll,
    lockCalcFrom,
    pickProduct,
    fetchRate,
    photoDraft,
    missingBasis,
    fieldErrors,
  } = a
  return (
    <Card data-tour="invoice-items">
      <CardHeader className="flex flex-row flex-wrap items-end justify-between gap-4 space-y-0">
        <div>
          <CardTitle className="text-base">
            {isCorrection ? 'Pozycje po korekcie' : isAdvance || isFinal ? 'Pozycje zamówienia' : 'Pozycje'}
          </CardTitle>
          {isCorrection && (
            <CardDescription>Wpisz pozycje tak, jak powinny wyglądać. Różnicę wyliczymy sami.</CardDescription>
          )}
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1.5">
            <Label className="text-xs">Ceny</Label>
            <Select value={f.calc_from} disabled={lockCalcFrom} onValueChange={v => set('calc_from', v as CalcFrom)}>
              <SelectTrigger aria-label="Ceny" className="w-[130px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="net">netto</SelectItem>
                <SelectItem value="gross">brutto</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Waluta</Label>
            <Select
              value={f.currency}
              disabled={isCorrection}
              onValueChange={v => {
                setF(p => ({ ...p, currency: v, exchange_rate: v === 'UAH' ? '' : p.exchange_rate }))
                if (v !== 'UAH') fetchRate(v)
              }}
            >
              <SelectTrigger aria-label="Waluta" className="w-[100px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CURRENCIES.map(c => (
                  <SelectItem key={c} value={c}>
                    {c}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {f.currency !== 'UAH' && (
            <div className="space-y-1.5">
              <Label className="text-xs" title={isCorrection ? FT_UI.correctionRate : undefined}>
                {isCorrection
                  ? FT_UI.rateSource.original
                  : (FT_UI.rateSource[f.exchange_rate_source] ?? FT_UI.rateSource.nbu)}{' '}
                {f.exchange_rate_date ? `(${f.exchange_rate_date})` : ''}
              </Label>
              <div className="flex gap-1">
                <Input
                  aria-label="Kurs waluty"
                  className="w-[110px]"
                  value={f.exchange_rate}
                  disabled={isCorrection}
                  onChange={e =>
                    setF(p => ({
                      ...p,
                      exchange_rate: e.target.value,
                      exchange_rate_source: 'manual',
                      exchange_rate_table: '',
                      exchange_rate_date: '',
                    }))
                  }
                />
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  onClick={() => fetchRate()}
                  disabled={rateLoading || isCorrection}
                  title="Завантажити курс НБУ на дату продажу"
                >
                  {rateLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                </Button>
              </div>
            </div>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {isCorrection && before.length > 0 && (
          <div className="space-y-2 rounded-lg border p-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium">Przed i po korekcie</span>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={zeroAll}
                  title="Ilości na 0: korekta do zera (zwrot całości)"
                >
                  <RotateCcw className="mr-1.5 h-3.5 w-3.5" /> Zwrot całości
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={resetItems}
                  title="Przywróć pozycje jak przed korektą"
                >
                  <Undo2 className="mr-1.5 h-3.5 w-3.5" /> Cofnij zmiany
                </Button>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[28rem] text-sm">
                <thead className="text-xs text-muted-foreground">
                  <tr className="border-b">
                    <th className="py-1 pr-2 text-left font-normal">Pozycja</th>
                    <th className="px-2 py-1 text-right font-normal">Przed</th>
                    <th className="px-2 py-1 text-right font-normal">Po</th>
                    <th className="py-1 pl-2 text-right font-normal">Różnica</th>
                  </tr>
                </thead>
                <tbody>
                  {Array.from({ length: Math.max(before.length, items.length) }, (_, i) => {
                    const b = before[i]
                    const a = items[i]
                    const gb = b ? (calcBefore.items[i]?.gross ?? 0) : 0
                    const ga = a ? (calc.items[i]?.gross ?? 0) : 0
                    const d = Math.round((ga - gb) * 100) / 100
                    if (!b && !(a && (a.name || Number(String(a.unit_price).replace(',', '.'))))) return null
                    return (
                      <tr key={i} className="border-b last:border-0">
                        <td className="max-w-[16rem] truncate py-1 pr-2">
                          {a?.name || b?.name}
                          <span className="ml-1 text-xs text-muted-foreground">
                            {b ? `${s(b.quantity)} × ${s(b.unit_price)}` : 'nowa'}
                            {a ? ` → ${s(a.quantity)} × ${s(a.unit_price)}` : ' → usunięta'}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-2 py-1 text-right text-muted-foreground">
                          {formatMoney(gb, f.currency)}
                        </td>
                        <td className="whitespace-nowrap px-2 py-1 text-right">{formatMoney(ga, f.currency)}</td>
                        <td
                          className={`whitespace-nowrap py-1 pl-2 text-right font-medium ${
                            d < 0
                              ? 'text-red-600 dark:text-red-400'
                              : d > 0
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-muted-foreground'
                          }`}
                        >
                          {d > 0 ? '+' : ''}
                          {formatMoney(d, f.currency)}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-muted-foreground">
              Zmień ilość lub cenę w pozycjach poniżej. Różnicę liczymy na bieżąco.
              {lockCalcFrom && ' Suma na dole jest z faktury w KSeF i może różnić się od pozycji o grosze.'}
            </p>
          </div>
        )}

        {items.map((it, i) => (
          <div key={i} className="grid gap-2 rounded-lg border p-3 *:min-w-0 md:grid-cols-12">
            <div className="space-y-1 md:col-span-4">
              <div className="flex items-center justify-between">
                <Label className="text-xs">Nazwa</Label>
                {products.length > 0 && (
                  <CatalogPicker products={products} departments={departments} onPick={p => pickProduct(i, p.id)} />
                )}
              </div>
              <Input
                aria-label="Nazwa"
                {...fieldProps(`item-${i}-name`, fieldErrors)}
                value={it.name}
                onChange={e => updateItem(i, { name: e.target.value })}
              />
              <FieldError k={`item-${i}-name`} errors={fieldErrors} />
            </div>
            <div className="space-y-1 md:col-span-1">
              <Label className="text-xs">Ilość</Label>
              <Input
                aria-label="Ilość"
                inputMode="decimal"
                value={s(it.quantity)}
                onChange={e => updateItem(i, { quantity: e.target.value })}
              />
            </div>
            <div className="space-y-1 md:col-span-1">
              <Label className="text-xs">J.m.</Label>
              <Input aria-label="J.m." value={it.unit} onChange={e => updateItem(i, { unit: e.target.value })} />
            </div>
            <div className="space-y-1 md:col-span-2">
              <Label className="text-xs">Cena {f.calc_from === 'gross' ? 'brutto' : 'netto'}</Label>
              <Input
                aria-label={`Cena ${f.calc_from === 'gross' ? 'brutto' : 'netto'}`}
                inputMode="decimal"
                value={s(it.unit_price)}
                onChange={e => updateItem(i, { unit_price: e.target.value })}
              />
            </div>
            <div className="space-y-1 md:col-span-1">
              <Label className="text-xs">Rabat %</Label>
              <Input
                aria-label="Rabat %"
                inputMode="decimal"
                value={s(it.discount_pct)}
                onChange={e => updateItem(i, { discount_pct: e.target.value })}
              />
            </div>
            <div className="space-y-1 md:col-span-2">
              <Label className="text-xs">VAT</Label>
              <Select value={it.vat_rate} onValueChange={v => updateItem(i, { vat_rate: v })}>
                <SelectTrigger aria-label="VAT">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(ossMode && isOssRate(it.vat_rate)
                    ? [...new Set([...(ossC?.rates ?? []).map(r => ossRateCode(r)), it.vat_rate])].map(c =>
                        getVatRate(c),
                      )
                    : COMMON_VAT_RATES.some(r => r.code === it.vat_rate)
                      ? COMMON_VAT_RATES
                      : VAT_RATES
                  ).map(r => (
                    <SelectItem key={r.code} value={r.code}>
                      {r.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-end justify-between gap-2 md:col-span-1 md:flex-col md:items-end">
              <span className="whitespace-nowrap text-sm font-medium">{(calc.items[i]?.gross ?? 0).toFixed(2)}</span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setItems(prev => (prev.length > 1 ? prev.filter((_, k) => k !== i) : [newItem()]))}
                title="Usuń pozycję"
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          </div>
        ))}
        <Button type="button" variant="outline" size="sm" onClick={() => setItems(prev => [...prev, newItem()])}>
          <Plus className="mr-1.5 h-4 w-4" /> Dodaj pozycję
        </Button>

        {usesZw && (
          <div
            className={`grid gap-3 rounded-lg border p-3 sm:grid-cols-[1fr_2fr] ${missingBasis ? 'border-2 border-red-500 bg-red-50 dark:bg-red-500/10' : 'border-amber-500/30 bg-amber-500/5'}`}
          >
            {missingBasis && (
              <div className="flex flex-col gap-2 sm:col-span-2 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm font-semibold text-red-700 dark:text-red-300">
                  Wpisz podstawę zwolnienia z VAT (stawka „zw”) – bez niej faktury nie da się{' '}
                  {photoDraft ? 'zatwierdzić' : 'wystawić'}. Zwykle stoi na dole faktury.
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="shrink-0"
                  onClick={() =>
                    setF(prev => ({
                      ...prev,
                      exemption_type: 'ustawa',
                      exemption_basis: 'ст. 197 Податкового кодексу України',
                    }))
                  }
                >
                  Вставити «ст. 197 Податкового кодексу України»
                </Button>
              </div>
            )}
            <div className="space-y-1.5">
              <Label>Podstawa zwolnienia</Label>
              <Select
                value=""
                onValueChange={v => {
                  const p = EXEMPTION_PRESETS[Number(v)]
                  if (p) setF(prev => ({ ...prev, exemption_type: p.type, exemption_basis: p.basis }))
                }}
              >
                <SelectTrigger aria-label="Podstawa zwolnienia">
                  <SelectValue placeholder="wybierz z listy…" />
                </SelectTrigger>
                <SelectContent>
                  {EXEMPTION_PRESETS.map((p, k) => (
                    <SelectItem key={k} value={String(k)}>
                      {p.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Przepis (trafi na fakturę)</Label>
              <Input
                aria-label="Przepis (trafi na fakturę)"
                value={f.exemption_basis}
                onChange={e => set('exemption_basis', e.target.value)}
                placeholder="напр. пп. 197.1.5 ст. 197 ПКУ"
                aria-invalid={missingBasis || undefined}
                className={missingBasis ? 'border-red-500 ring-1 ring-red-500' : undefined}
              />
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
