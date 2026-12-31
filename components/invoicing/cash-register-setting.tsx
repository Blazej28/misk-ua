'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Calculator, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Switch } from '@/components/ui/switch'
import { refreshCompanyAccess, useCompanyAccess } from '@/lib/use-company-access'

/**
 * Ustawienia faktur → „Kasa fiskalna”: włącza w firmie moduł sprzedaży z kasy fiskalnej
 * (karta „Sprzedaż z kasy fiskalnej” w Fakturach sprzedaży). To ten sam przełącznik, co w Ustawieniach programu → Moduły.
 * Zmienia Właściciel firmy albo superadmin.
 */
export function CashRegisterSetting({ companyId }: { companyId: string }) {
  const access = useCompanyAccess(companyId)
  const [saving, setSaving] = useState(false)
  const [local, setLocal] = useState<boolean | null>(null)
  if (!access) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Wczytywanie…
      </div>
    )
  }
  const on = local ?? access.modules?.cash_register === true
  const canEdit = access.isSuperAdmin || access.role === 'company_owner'

  const toggle = async (next: boolean) => {
    setSaving(true)
    setLocal(next)
    try {
      const r = await fetch('/api/company-modules', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId, modules: { cash_register: next } }),
      })
      const d = await r.json().catch(() => null)
      if (!r.ok) throw new Error(d?.error || 'Nie udało się zapisać')
      refreshCompanyAccess(companyId)
      toast.success(next ? 'Włączono kasę fiskalną' : 'Wyłączono kasę fiskalną', {
        description: next
          ? 'Karta „Sprzedaż z kasy fiskalnej” jest w Fakturach sprzedaży.'
          : 'Zapisane raporty zostają w rozliczeniach.',
      })
    } catch (e) {
      setLocal(!next)
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card className={on ? 'border-emerald-500/40' : undefined}>
      <CardHeader>
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <CardTitle className="flex items-center gap-2 text-base">
              <Calculator className="h-5 w-5 text-muted-foreground" /> Kasa fiskalna
            </CardTitle>
            <CardDescription>
              {on
                ? 'Włączone. W Fakturach sprzedaży jest karta „Sprzedaż z kasy fiskalnej”: „Wgraj raport z kasy” albo „Wpisz ręcznie”.'
                : 'Włącz, jeśli firma sprzedaje na kasie fiskalnej i co miesiąc dodaje raporty z kasy.'}
            </CardDescription>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {saving && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
            <Switch checked={on} disabled={!canEdit || saving} onCheckedChange={toggle} aria-label="Kasa fiskalna" />
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
          <li>Raport miesięczny lub raporty dobowe dodajesz zdjęciem (MiSKa odczyta kwoty) albo wpisujesz ręcznie.</li>
          <li>Sprzedaż z kasy liczy się w VAT, JPK i księdze razem z fakturami.</li>
          <li>Wyłączenie chowa kartę, ale nie kasuje zapisanych raportów: dalej liczą się w rozliczeniach.</li>
        </ul>
        <div className="rounded-lg border bg-muted/30 p-3">
          <p className="font-medium">Kasjer</p>
          <p className="mt-1 text-muted-foreground">
            Osoba, która ma tylko dodawać raporty z kasy: w{' '}
            <Link href="/client/my-accountants" className="font-medium text-primary hover:underline">
              Dostępach firmy
            </Link>{' '}
            nadaj jej rolę „Pracownik” i zaznacz „Kasjer: dodawanie raportów z kasy fiskalnej”. Kasjer dodaje raporty w
            „Moje dokumenty” i widzi tylko te, które sam dodał. Przy innych rolach też można zaznaczyć to uprawnienie.
          </p>
        </div>
        {!canEdit && <p className="text-muted-foreground">Kasę fiskalną włącza i wyłącza właściciel firmy.</p>}
      </CardContent>
    </Card>
  )
}
