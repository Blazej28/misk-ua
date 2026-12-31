'use client'

import { useEffect, useState } from 'react'
import { Loader2, Save } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/http/client'
import { DEFAULT_PRICING, type UsagePricing } from '@/lib/billing/pricing'

const FIELDS: { key: keyof UsagePricing; label: string; unit: string; hint?: string }[] = [
  { key: 'subscription_price', label: 'Abonament za firmę', unit: 'грн / miesiąc' },
  { key: 'sales_invoice_price', label: 'Wystawienie faktury sprzedaży', unit: 'грн / szt.' },
  { key: 'ksef_invoice_price', label: 'Pobranie faktury z KSeF', unit: 'грн / szt.' },
  {
    key: 'cost_invoice_price',
    label: 'Faktura kosztowa z OCR',
    unit: 'грн / szt.',
    hint: 'zdjęcie lub PDF odczytany przez AI',
  },
  { key: 'whatsapp_in_price', label: 'WhatsApp odebrany', unit: 'грн / szt.' },
  {
    key: 'whatsapp_out_price',
    label: 'WhatsApp wysłany w rozmowie',
    unit: 'грн / szt.',
    hint: 'odpowiedź w oknie 24 h',
  },
  {
    key: 'whatsapp_notification_price',
    label: 'WhatsApp powiadomienie',
    unit: 'грн / szt.',
    hint: 'szablon Meta „utility”',
  },
  {
    key: 'whatsapp_marketing_price',
    label: 'WhatsApp marketing',
    unit: 'грн / szt.',
    hint: 'szablon Meta „marketing”',
  },
  { key: 'ai_1k_tokens_price', label: 'Tokeny AI', unit: 'грн / 1000 tokenów' },
  { key: 'storage_gb_price', label: 'Przechowywanie dokumentów', unit: 'грн / 1 GB / miesiąc' },
]

type Key = keyof UsagePricing

/**
 * Cennik zużycia firmy wystawiającej faktury cykliczne (ceny netto).
 * Pozycja z ceną 0 nie trafia na fakturę.
 */
export function PricingForm({
  companyId,
  onSaved,
  suggested,
}: {
  companyId: string
  onSaved?: () => void
  /** Ceny z kalkulatora: wypełniają pola, zapis dalej wymaga „Zapisz cennik”. */
  suggested?: Partial<UsagePricing> | null
}) {
  const [values, setValues] = useState<Record<Key, string> | null>(null)
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)

  useEffect(() => {
    if (!suggested) return
    // kalkulator podpowiada tylko część pozycji – reszta zostaje bez zmian
    setValues(prev => {
      if (!prev) return prev
      const v = { ...prev }
      for (const f of FIELDS) {
        const n = suggested[f.key]
        if (typeof n === 'number') v[f.key] = String(n)
      }
      return v
    })
    setDirty(true)
  }, [suggested])

  useEffect(() => {
    let cancelled = false
    api<{ pricing: Record<Key, number> }>(`/api/billing/pricing?company_id=${encodeURIComponent(companyId)}`)
      .then(r => {
        if (cancelled) return
        const v = {} as Record<Key, string>
        for (const f of FIELDS) v[f.key] = String(r.pricing[f.key] ?? 0)
        setValues(v)
      })
      .catch(e => toast.error((e as Error).message))
    return () => {
      cancelled = true
    }
  }, [companyId])

  const save = async () => {
    if (!values) return
    setSaving(true)
    try {
      await api('/api/billing/pricing', { method: 'PUT', body: JSON.stringify({ company_id: companyId, ...values }) })
      toast.success('Zapisano cennik')
      setDirty(false)
      onSaved?.()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  if (!values) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Wczytywanie cennika…
      </div>
    )
  }
  return (
    <div className="space-y-3">
      {FIELDS.every(f => !Number(String(values[f.key]).replace(',', '.'))) && (
        <p className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-300">
          Cennik nie jest jeszcze ustawiony (same zera), więc zużycie nie trafi na faktury. Wpisz ceny netto i kliknij
          „Zapisz cennik”.
        </p>
      )}
      {dirty && (
        <p className="rounded-md border border-sky-500/40 bg-sky-500/10 px-3 py-2 text-xs text-sky-200">
          Ceny zmienione. Nie są jeszcze zapisane: sprawdź je i kliknij „Zapisz cennik”.
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {FIELDS.map(f => (
          <div key={f.key} className="space-y-1.5">
            <Label htmlFor={`price-${f.key}`} className="text-xs">
              {f.label}
            </Label>
            <Input
              id={`price-${f.key}`}
              inputMode="decimal"
              value={values[f.key]}
              onChange={e => {
                setValues({ ...values, [f.key]: e.target.value })
                setDirty(true)
              }}
            />
            <p className="text-[11px] text-muted-foreground">
              {f.unit} netto{f.hint ? ` · ${f.hint}` : ''}
            </p>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" onClick={save} disabled={saving}>
          {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
          Zapisz cennik
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            const v = {} as Record<Key, string>
            for (const f of FIELDS) v[f.key] = String(DEFAULT_PRICING[f.key])
            setValues(v)
            setDirty(true)
          }}
        >
          Cennik domyślny
        </Button>
        <p className="text-xs text-muted-foreground">
          Abonament i zużycie z poprzedniego miesiąca trafiają na fakturę cykliczną jako osobne pozycje; cena 0 =
          pozycja pominięta. Nowe ceny obowiązują tylko na fakturach wystawionych po zapisie.
        </p>
      </div>
    </div>
  )
}
