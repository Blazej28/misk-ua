'use client'

import { useMemo, useState } from 'react'
import { AlertTriangle, CheckCircle2, Info, Loader2, ShieldCheck } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  TRANSACTION_TYPES,
  classifyTransaction,
  isClassificationConfirmed,
  isForeignBuyer,
  transactionLabel,
  type ClassificationInput,
  type TransactionType,
} from '@/lib/invoicing/foreign-trade'
import { FT_SPECIAL_RATES, FT_T, FT_UI, FT_ZERO_LIKE } from '@/lib/invoicing/foreign-trade-country'
import { getVatRate } from '@/lib/invoicing/vat'
import { useCompanyAccess } from '@/lib/use-company-access'
import { api } from './api'

export interface ForeignTradeValues {
  buyer_country: string
  buyer_id_type: string
  buyer_eu_code: string
  buyer_tax_id: string
  transaction_type: string
  vies_status: string
  vies_checked_at: string
  vies_request_id: string
  vies_name: string
  vies_address: string
  /** Podpis wyniku VIES z serwera (bez niego zapis faktury pomija pola VIES) */
  vies_sig?: string
}

/**
 * Panel w edytorze faktury: rodzaj transakcji (z podpowiedzią), sprawdzenie numeru VAT UE w VIES,
 * błędy/ostrzeżenia klasyfikacji i potwierdzenie przez księgową. Widoczny przy nabywcy z zagranicy,
 * przy stawkach 0%/np/oo albo gdy rodzaj transakcji jest już wybrany.
 */
export function ForeignTradePanel({
  companyId,
  invoiceId,
  values,
  items,
  productKinds,
  stored,
  confirm,
  onConfirm,
  onChange,
  onRequest,
  requesting,
}: {
  companyId: string
  invoiceId?: string
  values: ForeignTradeValues
  items: { vat_rate: string; product_id?: string | null; name?: string; unit_price?: string | number }[]
  /** product_id → 'product' | 'service' (z cennika) */
  productKinds: Map<string, string>
  /** Potwierdzenie zapisane przy fakturze */
  stored: {
    classification_confirmed_at?: string | null
    classification_fingerprint?: string | null
    classification_requested_at?: string | null
  } | null
  confirm: boolean
  onConfirm: (v: boolean) => void
  onChange: (patch: Partial<ForeignTradeValues>) => void
  onRequest: () => void
  requesting: boolean
}) {
  const access = useCompanyAccess(companyId)
  const canConfirm = !!access && (access.isSuperAdmin || access.permissions.includes('finance'))
  const [viesLoading, setViesLoading] = useState(false)

  const input: ClassificationInput = useMemo(
    () => ({
      buyer_country: values.buyer_country,
      buyer_id_type: values.buyer_id_type,
      buyer_eu_code: values.buyer_eu_code,
      buyer_tax_id: values.buyer_tax_id,
      transaction_type: values.transaction_type || null,
      vies_status: values.vies_status || null,
      items: items
        .filter(i => (i.name ?? '').trim() || Number(i.unit_price))
        .map(i => {
          const k = i.product_id ? productKinds.get(i.product_id) : undefined
          return { vat_rate: getVatRate(i.vat_rate).code, kind: k === 'product' || k === 'service' ? k : null }
        }),
    }),
    [values, items, productKinds],
  )
  const cls = useMemo(() => classifyTransaction(input), [input])
  const confirmedBefore = stored ? isClassificationConfirmed({ ...input, ...stored }) : false
  const visible =
    isForeignBuyer(input) || input.items.some(i => FT_ZERO_LIKE.includes(i.vat_rate)) || !!values.transaction_type
  if (!visible) return null

  const checkVies = async () => {
    setViesLoading(true)
    try {
      const r = await api<{
        status: string
        checkedAt: string
        requestId: string | null
        name: string | null
        address: string | null
        error: string | null
        sig?: string
      }>('/api/invoicing/vies', {
        method: 'POST',
        body: JSON.stringify({
          company_id: companyId,
          country: values.buyer_eu_code,
          number: values.buyer_tax_id,
          invoice_id: invoiceId,
        }),
      })
      onChange({
        vies_status: r.status,
        vies_checked_at: r.checkedAt,
        vies_request_id: r.requestId ?? '',
        vies_name: r.name ?? '',
        vies_address: r.address ?? '',
        vies_sig: r.sig ?? '',
      })
      if (r.status === 'valid') toast.success(FT_UI.viesValid(r.name, r.requestId))
      else if (r.status === 'invalid') toast.error(FT_UI.viesInvalid)
      else toast.warning(FT_UI.viesUnavailable(r.error))
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setViesLoading(false)
    }
  }

  const viesLine =
    values.vies_status === 'valid'
      ? FT_UI.viesValid(values.vies_name || null, values.vies_request_id || null)
      : values.vies_status === 'invalid'
        ? FT_UI.viesInvalid
        : values.vies_status === 'unavailable'
          ? FT_UI.viesUnavailable(null)
          : null

  return (
    <Card data-foreign-trade>
      <CardHeader>
        <CardTitle className="text-base">{FT_UI.title}</CardTitle>
        <CardDescription>{FT_UI.description}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <div className="grid gap-3 sm:grid-cols-[minmax(0,320px)_1fr] sm:items-end">
          <div className="space-y-1.5">
            <Label>{FT_UI.typeLabel}</Label>
            <Select
              value={values.transaction_type || 'none'}
              onValueChange={v => onChange({ transaction_type: v === 'none' ? '' : v })}
            >
              <SelectTrigger aria-label={FT_UI.typeLabel}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">{FT_UI.choose}</SelectItem>
                {TRANSACTION_TYPES.filter(
                  t =>
                    t === 'domestic' ||
                    t === values.transaction_type ||
                    (FT_SPECIAL_RATES as Record<string, readonly string[]>)[t].length > 0,
                ).map(t => (
                  <SelectItem key={t} value={t}>
                    {transactionLabel(t)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="text-xs text-muted-foreground">
            {cls.suggested ? (
              <span className="flex flex-wrap items-center gap-2">
                {FT_UI.suggested(transactionLabel(cls.suggested))}
                {values.transaction_type !== cls.suggested && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => onChange({ transaction_type: cls.suggested as TransactionType })}
                  >
                    {FT_UI.useSuggested}
                  </Button>
                )}
              </span>
            ) : (
              FT_UI.noSuggestion
            )}
          </div>
        </div>
        {values.transaction_type && (
          <p className="text-xs text-muted-foreground">{FT_T.hints[values.transaction_type as TransactionType]}</p>
        )}

        {values.buyer_id_type === 'UE' && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={checkVies}
              disabled={viesLoading || !values.buyer_tax_id}
            >
              {viesLoading ? (
                <Loader2 className="mr-1 h-4 w-4 animate-spin" />
              ) : (
                <ShieldCheck className="mr-1 h-4 w-4" />
              )}
              {FT_UI.vies}
            </Button>
            {viesLine && (
              <span
                className={
                  values.vies_status === 'valid'
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-amber-700 dark:text-amber-400'
                }
              >
                {viesLine}
                {values.vies_checked_at
                  ? ` · ${FT_UI.viesChecked(values.vies_checked_at.slice(0, 16).replace('T', ' '))}`
                  : ''}
              </span>
            )}
          </div>
        )}

        {cls.errors.length > 0 && (
          <ul className="space-y-1 rounded-md border border-red-300 bg-red-50 p-3 text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
            {cls.errors.map(e => (
              <li key={e} className="flex gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                {e}
              </li>
            ))}
          </ul>
        )}
        {cls.warnings.length > 0 && (
          <ul className="space-y-1 text-xs text-muted-foreground">
            {cls.warnings.map(w => (
              <li key={w} className="flex gap-2">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                {w}
              </li>
            ))}
          </ul>
        )}
        {cls.annotations.length > 0 && (
          <p className="text-xs">
            <span className="text-muted-foreground">{FT_UI.annotations} </span>
            {cls.annotations.join(' · ')}
          </p>
        )}

        {cls.needsConfirmation && !cls.errors.length && (
          <div className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
            <p className="font-medium">{FT_UI.needsConfirmation}</p>
            <ul className="list-disc space-y-0.5 pl-5 text-xs">
              {cls.reasons.map(r => (
                <li key={r}>{r}</li>
              ))}
            </ul>
            {confirmedBefore ? (
              <p className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="h-4 w-4" /> {FT_UI.confirmed}
              </p>
            ) : canConfirm ? (
              <label className="flex items-start gap-2 pt-1">
                <Checkbox checked={confirm} onCheckedChange={v => onConfirm(v === true)} className="mt-0.5" />
                <span>{FT_UI.confirmLabel}</span>
              </label>
            ) : (
              <div className="space-y-2 text-xs">
                <p>{FT_UI.cannotConfirm}</p>
                {stored?.classification_requested_at ? (
                  <p className="font-medium">{FT_UI.requested}</p>
                ) : (
                  <Button type="button" size="sm" variant="outline" onClick={onRequest} disabled={requesting}>
                    {requesting && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
                    {FT_UI.request}
                  </Button>
                )}
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
