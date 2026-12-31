'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useState } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'
import { toast } from 'sonner'

type Field = { path: string; label: string; unit: 'грн' | '%'; group: string; value: number; default: number }
type FpFs = { value: string; confirmed: { source: string; at: string | null } | null }
type Data = {
  year: number
  exact: boolean
  updatedAt: string | null
  canEdit: boolean
  fields: Field[]
  fpFs?: FpFs | null
}

export default function PayrollSettingsPage() {
  const [year, setYear] = useState(new Date().getFullYear())
  const [data, setData] = useState<Data | null>(null)
  const [values, setValues] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [journal, setJournal] = useState('')

  const load = useCallback(async (y: number) => {
    const res = await fetch(`/api/hr/payroll/params?year=${y}`)
    if (!res.ok) return toast.error('Nie udało się wczytać parametrów')
    const d = (await res.json()) as Data
    setData(d)
    setJournal(d.fpFs?.confirmed?.source ?? '')
    setValues(Object.fromEntries(d.fields.map(f => [f.path, String(f.value).replace('.', ',')])))
  }, [])

  useEffect(() => {
    if (year >= 2025 && year <= 2100) load(year)
  }, [year, load])

  const save = async (reset = false) => {
    if (!data) return
    setSaving(true)
    try {
      const body = reset
        ? {}
        : Object.fromEntries(Object.entries(values).map(([k, v]) => [k, Number(v.replace(',', '.'))]))
      const res = await fetch('/api/hr/payroll/params', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ year, values: body }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error || 'Nie udało się zapisać')
      toast.success(reset ? 'Przywrócono stawki ustawowe' : `Zapisano parametry na ${year} r.`)
      load(year)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const confirmFpFs = async (source: string | null) => {
    setSaving(true)
    try {
      const res = await fetch('/api/hr/payroll/params', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ year, fp_fs_source: source }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error || 'Nie udało się zapisać')
      toast.success(source ? `Stawka FP i FS na ${year} r. potwierdzona` : 'Potwierdzenie cofnięte')
      load(year)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const groups = data ? [...new Set(data.fields.map(f => f.group))] : []

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Ustawienia wynagrodzeń</h1>
        <p className="mt-2 text-muted-foreground">
          Stawki ZUS, PIT i limity, według których program nalicza listy płac i liczy kalkulator. Wartości ustawowe są
          wpisane, a administrator może je zmienić, gdy zmienią się przepisy.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Rok</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          <Input
            aria-label="Rok"
            type="number"
            value={year}
            min={2025}
            max={2100}
            onChange={e => setYear(parseInt(e.target.value) || year)}
            className="max-w-xs"
          />
          {data && !data.exact && (
            <p className="text-sm text-amber-700">
              Na {year} r. nie ma jeszcze sprawdzonych parametrów – pokazane są stawki z poprzedniego roku. Uzupełnij
              je, gdy zostaną ogłoszone.
            </p>
          )}
          {data?.updatedAt && (
            <p className="text-xs text-muted-foreground">
              Ostatnia zmiana: {new Date(data.updatedAt).toLocaleString(APP_LOCALE)}
            </p>
          )}
          {data && !data.canEdit && (
            <p className="text-xs text-muted-foreground">
              Zmieniać może tylko administrator programu. Stawka wypadkowa firmy jest w ZUS klientów.
            </p>
          )}
        </CardContent>
      </Card>

      {data?.fpFs && (
        <Card>
          <CardHeader>
            <CardTitle>Fundusz Pracy i Fundusz Solidarnościowy {year}</CardTitle>
            <CardDescription>
              {data.fpFs.confirmed
                ? `Potwierdzone: ${data.fpFs.confirmed.source}. Pliki KEDU i kwoty ZUS za ${year} r. są odblokowane.`
                : `Stawka tymczasowa: ${data.fpFs.value}. Pliki KEDU ze składką FP za ${year} r. są zablokowane, dopóki administrator nie potwierdzi publikacji ustawy budżetowej.`}
            </CardDescription>
          </CardHeader>
          {data.canEdit && (
            <CardContent className="space-y-2">
              <Label htmlFor="fp-fs-journal">Publikacja ustawy budżetowej</Label>
              <div className="flex flex-wrap gap-2">
                <Input
                  id="fp-fs-journal"
                  value={journal}
                  placeholder={`Dz.U. ${year} poz. …`}
                  onChange={e => setJournal(e.target.value)}
                  className="max-w-xs"
                />
                <Button onClick={() => confirmFpFs(journal)} disabled={saving || !journal.trim()}>
                  Potwierdź stawkę
                </Button>
                {data.fpFs.confirmed && (
                  <Button variant="outline" onClick={() => confirmFpFs(null)} disabled={saving}>
                    Cofnij potwierdzenie
                  </Button>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                Potwierdź tylko, gdy w ustawie są te same stawki. Inne stawki wymagają zmiany w programie.
              </p>
            </CardContent>
          )}
        </Card>
      )}

      {data &&
        groups.map(g => (
          <Card key={g}>
            <CardHeader>
              <CardTitle>{g === 'Kwoty' ? `Kwoty i limity ${year}` : `Stawki ${year}`}</CardTitle>
              <CardDescription>
                {g === 'Kwoty' ? 'W złotych' : 'W procentach'}. Pole różne od ustawowego jest podświetlone.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 md:grid-cols-2">
              {data.fields
                .filter(f => f.group === g)
                .map(f => {
                  const changed = Number((values[f.path] ?? '').replace(',', '.')) !== f.default
                  return (
                    <div key={f.path}>
                      <Label>
                        {f.label} ({f.unit})
                      </Label>
                      <Input
                        aria-label={`${f.label} (${f.unit})`}
                        inputMode="decimal"
                        value={values[f.path] ?? ''}
                        disabled={!data.canEdit}
                        onChange={e => setValues(v => ({ ...v, [f.path]: e.target.value }))}
                        className={`mt-1 ${changed ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/30' : ''}`}
                      />
                      {changed && (
                        <p className="mt-1 text-xs text-muted-foreground">
                          Ustawowo: {String(f.default).replace('.', ',')}
                        </p>
                      )}
                    </div>
                  )
                })}
            </CardContent>
          </Card>
        ))}

      {data?.canEdit && (
        <div className="flex gap-2">
          <Button onClick={() => save(false)} disabled={saving}>
            Zapisz ustawienia
          </Button>
          <Button variant="outline" onClick={() => save(true)} disabled={saving}>
            Resetuj do ustawowych
          </Button>
        </div>
      )}
    </div>
  )
}
