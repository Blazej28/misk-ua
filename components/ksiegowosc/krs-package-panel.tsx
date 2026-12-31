'use client'

import { useEffect, useState } from 'react'
import { AlertTriangle, ExternalLink, FileText, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { APP_LOCALE } from '@/lib/country'
import {
  ACTIVITY_FIELDS,
  docProblem,
  krsDocHtml,
  KRS_DOCS,
  krsSteps,
  LOSS_USES,
  PROFIT_USES,
  resultLeft,
  type KrsData,
  type KrsDoc,
  type KrsDocInput,
  type StepKey,
} from '@/lib/gl/krs-package'
import { parseAmount, pickPrevious } from '@/lib/gl/previous-year'
import type { Statements } from '@/lib/gl/ledger'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { amountText, loadStatement, saveStatement, useUnsaved, type StatementPayload } from './statement-data'

const pln = (v: number) => `${v.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} грн`
const day = (d: string) => d.split('-').reverse().join('.')
const sales = (s: Statements) => s.pl.filter(p => p.key === 'A.I' || p.key === 'A.IV').reduce((t, p) => t + p.value, 0)

/** Droga sprawozdania od podpisu do KRS: podział wyniku, dokumenty do druku i kroki z terminami. */
export function KrsPackagePanel({
  companyId,
  year,
  onGoToEsf,
}: {
  companyId: string
  year: number
  onGoToEsf: () => void
}) {
  const [payload, setPayload] = useState<StatementPayload | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [krs, setKrs] = useState<KrsData | null>(null)
  const [amounts, setAmounts] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)

  const net = payload?.current.netResult ?? 0
  const uses = net >= 0 ? PROFIT_USES : LOSS_USES
  const invalid = uses.some(u => {
    const n = parseAmount(amounts[u.key] ?? '')
    return n === null || n < 0
  })
  const result = Object.fromEntries(uses.map(u => [u.key, Math.max(0, parseAmount(amounts[u.key] ?? '') ?? 0)]))
  const store = async () => {
    if (!krs) return
    await saveStatement(companyId, year, 'krs', { ...krs, result })
    markSaved([krs, amounts])
  }
  const markSaved = useUnsaved([krs, amounts], payload?.canEdit && !invalid ? store : null)

  useEffect(() => {
    let off = false
    loadStatement(companyId, year)
      .then(p => {
        if (off) return
        setPayload(p)
        setKrs(p.saved.krs)
        const texts = Object.fromEntries(Object.entries(p.saved.krs.result).map(([k, n]) => [k, amountText(n)]))
        setAmounts(texts)
        markSaved([p.saved.krs, texts])
      })
      .catch(e => !off && setError((e as Error).message))
    return () => {
      off = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId, year])

  if (error) return <p className="p-4 text-sm text-red-600">{error}</p>
  if (!payload || !krs)
    return (
      <p className="p-4 text-sm text-muted-foreground">
        <Loader2 className="mr-2 inline h-4 w-4 animate-spin" />
        Wczytywanie…
      </p>
    )

  const { current, saved, subject, from, to } = payload
  const ro = !payload.canEdit
  const data: KrsData = { ...krs, result }
  const left = resultLeft(net, result)
  const prev = pickPrevious(saved.previous, payload.ledgerPrevious)
  const steps = krsSteps({
    data,
    yearEnd: to,
    audited: !!saved.statement?.intro.audited,
    today: new Date().toLocaleDateString('sv-SE'),
  })
  const doc: KrsDocInput = {
    company: subject,
    from,
    to,
    unit: saved.statement?.unit ?? 'mala',
    assets: current.assets,
    revenue: sales(current),
    net,
    previous: prev && { assets: prev.assets, revenue: sales(prev), net: prev.netResult },
    data,
  }
  const isZoo = !subject.legalForm || subject.legalForm === 'spolka_zoo'
  const docs = KRS_DOCS.filter(d => d.key !== 'activity' || krs.activity)

  const setStep = (k: StepKey, v: string) => {
    const next = { ...krs.steps }
    if (v) next[k] = v
    else delete next[k]
    setKrs({ ...krs, steps: next })
  }
  const save = async () => {
    setBusy(true)
    try {
      await store()
      toast.success('Zapisano')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const openDoc = (k: KrsDoc) => {
    const problem = docProblem(k, doc)
    if (problem) return toast.error(problem)
    const w = window.open('', '_blank')
    if (!w) return toast.error('Przeglądarka zablokowała nowe okno')
    w.document.write(krsDocHtml(k, doc))
    w.document.close()
    w.focus()
    w.print()
  }

  return (
    <div className="space-y-4">
      {!saved.statement && (
        <p className="flex flex-wrap items-center gap-2 text-sm text-amber-700 dark:text-amber-400">
          <AlertTriangle className="h-4 w-4 shrink-0" /> Najpierw uzupełnij i zapisz dane w zakładce{' '}
          <button type="button" className="underline" onClick={onGoToEsf}>
            e-Sprawozdanie
          </button>
        </p>
      )}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Kroki do złożenia w KRS</CardTitle>
          <CardDescription>
            Wpisz datę przy każdym wykonanym kroku. Program sam nie podpisuje i nie wysyła dokumentów do KRS.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="w-56">
            <Label className="text-xs">Planowana data zgromadzenia wspólników</Label>
            <Input
              aria-label="Planowana data zgromadzenia wspólników"
              type="date"
              disabled={ro}
              value={krs.meeting ?? ''}
              onChange={e => setKrs({ ...krs, meeting: e.target.value || null })}
            />
          </div>
          <ol className="space-y-2">
            {steps.map((s, i) => (
              <li
                key={s.key}
                className="flex flex-col gap-2 rounded-md border p-3 sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="space-y-1">
                  <p className="text-sm font-medium">
                    {i + 1}. <span>{s.title}</span>{' '}
                    {s.done ? (
                      <Badge variant="secondary">Zrobione</Badge>
                    ) : (
                      s.late && <Badge variant="destructive">Po terminie</Badge>
                    )}
                  </p>
                  <p className="text-xs text-muted-foreground">{s.text}</p>
                  {s.due && !s.done && <p className="text-xs">Termin: {day(s.due)}</p>}
                  {(s.key === 'filed' || s.key === 'filed_unapproved') && (
                    <a
                      href="https://prs.ms.gov.pl"
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-xs underline"
                    >
                      <ExternalLink className="h-3 w-3" /> Otwórz prs.ms.gov.pl
                    </a>
                  )}
                </div>
                <Input
                  aria-label={s.title}
                  type="date"
                  className="w-40 shrink-0"
                  disabled={ro}
                  value={s.done ?? ''}
                  onChange={e => setStep(s.key, e.target.value)}
                />
              </li>
            ))}
          </ol>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">{net >= 0 ? 'Podział zysku' : 'Pokrycie straty'}</CardTitle>
          <CardDescription>
            {net >= 0 ? 'Zysk netto' : 'Strata netto'} za {year}: {pln(Math.abs(net))}. O podziale decydują wspólnicy.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {uses.map(u => (
              <div key={u.key}>
                <Label className="text-xs">{u.label}</Label>
                <Input
                  aria-label={u.label}
                  inputMode="decimal"
                  disabled={ro}
                  value={amounts[u.key] ?? ''}
                  placeholder="0,00"
                  onChange={e => setAmounts({ ...amounts, [u.key]: e.target.value })}
                />
              </div>
            ))}
          </div>
          {invalid ? (
            <p className="text-sm text-red-600">Podaj kwoty bez minusa, np. 1234,56.</p>
          ) : Math.abs(left) >= 0.01 ? (
            <p className="text-sm text-amber-700 dark:text-amber-400">Zostało do rozdzielenia: {pln(left)}</p>
          ) : (
            <p className="text-sm text-emerald-700">Cały wynik jest rozdzielony.</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Sprawozdanie z działalności</CardTitle>
          <CardDescription>
            Spółka mikro albo mała może go nie sporządzać, jeśli w informacji dodatkowej poda informacje o udziałach
            własnych (pytanie w zakładce „e-Sprawozdanie”).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <label className="flex items-center gap-2 text-sm">
            <Switch disabled={ro} checked={krs.activity} onCheckedChange={v => setKrs({ ...krs, activity: v })} />{' '}
            spółka sporządza sprawozdanie z działalności
          </label>
          {krs.activity && (
            <div className="grid gap-3 md:grid-cols-2">
              {ACTIVITY_FIELDS.map(f => (
                <div key={f.key}>
                  <Label className="text-xs">{f.label}</Label>
                  <Textarea
                    aria-label={f.label}
                    rows={3}
                    disabled={ro}
                    value={krs.activityText[f.key] ?? ''}
                    onChange={e => setKrs({ ...krs, activityText: { ...krs.activityText, [f.key]: e.target.value } })}
                  />
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Dokumenty do wydruku</CardTitle>
          <CardDescription>
            Wzory z kwotami z ksiąg. Przeczytaj je przed podpisaniem i porównaj z umową spółki. Imiona, nazwiska i
            wyniki głosowania wpisuje się na dokumencie, program ich nie zapisuje.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {isZoo ? (
            <div className="flex flex-wrap gap-2">
              {docs.map(d => (
                <Button
                  key={d.key}
                  size="sm"
                  variant="outline"
                  disabled={invalid || !payload.hasEntries}
                  onClick={() => openDoc(d.key)}
                >
                  <FileText className="mr-2 h-4 w-4" /> {d.label}
                </Button>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              Wzory dokumentów są przygotowane dla spółki z o.o. W innej formie prawnej uchwałę podejmuje inny organ.
            </p>
          )}
        </CardContent>
      </Card>

      {!ro && (
        <Button onClick={save} disabled={busy || invalid}>
          {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Zapisz
        </Button>
      )}
    </div>
  )
}
