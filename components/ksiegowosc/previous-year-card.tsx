'use client'

import { useEffect, useState } from 'react'
import { AlertTriangle, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { APP_LOCALE } from '@/lib/country'
import { BS_POSITIONS, PL_POSITIONS } from '@/lib/gl/chart'
import {
  BS_COMPUTED,
  bsFromOpening,
  parseAmount,
  previousStatements,
  type PreviousSource,
  type PreviousYear,
} from '@/lib/gl/previous-year'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { amountText, saveStatement, useUnsaved } from './statement-data'

const pln = (v: number) => v.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const texts = (v: Record<string, number>) => Object.fromEntries(Object.entries(v).map(([k, n]) => [k, amountText(n)]))

/** Dane za rok poprzedni: z ksiąg, wpisane ręcznie albo brak (pierwszy rok działalności). */
export function PreviousYearCard({
  companyId,
  year,
  saved,
  hasLedger,
  opening,
  canEdit,
  onSaved,
}: {
  companyId: string
  year: number
  saved: PreviousYear | null
  hasLedger: boolean
  opening: Record<string, number> | null
  canEdit: boolean
  onSaved: (p: PreviousYear) => void
}) {
  const [source, setSource] = useState<PreviousSource | null>(saved?.source ?? (hasLedger ? 'ledger' : null))
  const [bs, setBs] = useState<Record<string, string>>(() => texts(saved?.bs ?? {}))
  const [pl, setPl] = useState<Record<string, string>>(() => texts(saved?.pl ?? {}))
  const [busy, setBusy] = useState(false)

  const invalid = [...Object.values(bs), ...Object.values(pl)].some(v => parseAmount(v) === null)
  const nums = (v: Record<string, string>) =>
    Object.fromEntries(Object.entries(v).map(([k, t]) => [k, parseAmount(t) ?? 0]))
  const st = previousStatements({ bs: nums(bs), pl: nums(pl) })
  const diff = st.assets - st.liabilities

  const store = async () => {
    if (!source) return
    const data: PreviousYear = { source, bs: nums(bs), pl: nums(pl) }
    await saveStatement(companyId, year, 'previous', data)
    markSaved([source, bs, pl])
    onSaved(data)
  }
  const markSaved = useUnsaved([source, bs, pl], canEdit && source && !invalid ? store : null)
  useEffect(() => {
    // stan początkowy = dane z bazy
    markSaved([source, bs, pl])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const save = async () => {
    setBusy(true)
    try {
      await store()
      toast.success('Zapisano dane za rok poprzedni')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const field = (
    key: string,
    label: string,
    vals: Record<string, string>,
    set: (v: Record<string, string>) => void,
  ) => (
    <label key={key} className="flex items-center justify-between gap-3 border-b py-1 text-sm">
      <span>{label}</span>
      {key === BS_COMPUTED ? (
        <span className="w-36 shrink-0 pr-3 text-right tabular-nums text-muted-foreground">{pln(st.netResult)}</span>
      ) : (
        <Input
          aria-label={label}
          inputMode="decimal"
          disabled={!canEdit}
          className={`h-8 w-36 shrink-0 text-right tabular-nums ${parseAmount(vals[key] ?? '') === null ? 'border-red-500' : ''}`}
          value={vals[key] ?? ''}
          placeholder="0,00"
          onChange={e => set({ ...vals, [key]: e.target.value })}
        />
      )}
    </label>
  )
  const total = (label: string, v: number) => (
    <p className="flex justify-between gap-3 py-1 pr-3 text-sm font-semibold">
      <span>{label}</span>
      <span className="tabular-nums">{pln(v)}</span>
    </p>
  )
  const SOURCES: [PreviousSource, string][] = [
    ['ledger', 'Z ksiąg w programie'],
    ['manual', 'Wpisane ręcznie'],
    ['none', 'Firma wtedy nie działała'],
  ]

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">Dane za rok poprzedni ({year - 1})</CardTitle>
        <CardDescription>
          Sprawozdanie pokazuje dwie kolumny: rok bieżący i poprzedni. Jeśli poprzedni rok prowadziło inne biuro,
          przepisz kwoty z tamtego sprawozdania.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap gap-2">
          {SOURCES.filter(([k]) => k !== 'ledger' || hasLedger).map(([k, label]) => (
            <Button
              key={k}
              size="sm"
              variant={source === k ? 'default' : 'outline'}
              disabled={!canEdit}
              onClick={() => setSource(k)}
            >
              {label}
            </Button>
          ))}
        </div>
        {!source && (
          <p className="flex items-center gap-2 text-sm text-amber-700 dark:text-amber-400">
            <AlertTriangle className="h-4 w-4 shrink-0" /> W programie nie ma ksiąg za poprzedni rok. Wybierz, skąd
            wziąć dane, inaczej kolumna będzie miała same zera.
          </p>
        )}
        {source === 'manual' && (
          <>
            <div className="grid gap-6 lg:grid-cols-2 2xl:grid-cols-3">
              <div>
                <h3 className="mb-1 text-sm font-semibold">1. Rachunek zysków i strat</h3>
                {PL_POSITIONS.map(p => field(p.key, p.label, pl, setPl))}
                {total('Zysk (strata) netto', st.netResult)}
              </div>
              {(['A', 'P'] as const).map(side => (
                <div key={side}>
                  <h3 className="mb-1 text-sm font-semibold">{side === 'A' ? '2. Aktywa' : '3. Pasywa'}</h3>
                  {BS_POSITIONS.filter(b => b.side === side).map(b => field(b.key, b.label, bs, setBs))}
                  {total(side === 'A' ? 'Aktywa razem' : 'Pasywa razem', side === 'A' ? st.assets : st.liabilities)}
                </div>
              ))}
            </div>
            {opening && canEdit && (
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <Button size="sm" variant="outline" onClick={() => setBs(texts(bsFromOpening(opening, st.netResult)))}>
                  Wstaw z bilansu otwarcia
                </Button>
                Najpierw wpisz rachunek zysków i strat: wynik odejmujemy od zysku z lat ubiegłych.
              </div>
            )}
            {invalid ? (
              <p className="text-sm text-red-600">Popraw kwoty w czerwonych polach, np. 1234,56.</p>
            ) : Math.abs(diff) >= 0.01 ? (
              <p className="flex items-center gap-2 text-sm text-red-600">
                <AlertTriangle className="h-4 w-4 shrink-0" /> Aktywa i pasywa różnią się o {pln(diff)} грн.
              </p>
            ) : (
              st.assets !== 0 && <p className="text-sm text-emerald-700">Suma aktywów równa sumie pasywów.</p>
            )}
          </>
        )}
        {canEdit && (
          <Button onClick={save} disabled={busy || !source || (source === 'manual' && invalid)}>
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Zapisz rok poprzedni
          </Button>
        )}
      </CardContent>
    </Card>
  )
}
