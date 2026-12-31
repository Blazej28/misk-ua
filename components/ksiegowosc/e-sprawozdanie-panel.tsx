'use client'

import { useEffect, useState } from 'react'
import { AlertTriangle, Download, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import type { EsfIntro, EsfUnit } from '@/lib/gl/e-sprawozdanie'
import { pickPrevious } from '@/lib/gl/previous-year'
import { noteConflicts, overLimit, unanswered, type NoteAnswers, type StatementForm } from '@/lib/gl/statement-notes'
import { PreviousYearCard } from './previous-year-card'
import { StatementNotesForm } from './statement-notes-form'
import { loadStatement, saveStatement, useUnsaved, type StatementPayload } from './statement-data'
import { todayInCountry } from '@/lib/today'

const UNIT_TEXTS = ['simplifications', 'result', 'statements'] as const
const today = () => todayInCountry()

/** Do 24.12.2026 teksty były tylko w przeglądarce – wczytujemy je, dopóki w bazie nie ma zapisu. */
function browserDraft(cid: string, year: number): { intro?: Partial<EsfIntro>; notes?: string; unit?: EsfUnit } {
  try {
    return JSON.parse(localStorage.getItem(`esf:${cid}:${year}`) ?? '{}')
  } catch {
    return {}
  }
}

export function ESprawozdaniePanel({
  companyId,
  year,
  onGoToJpk,
  onGoToKrs,
  onPreviousSaved,
}: {
  companyId: string
  year: number
  onGoToJpk: () => void
  onGoToKrs: () => void
  onPreviousSaved: () => void
}) {
  const [data, setData] = useState<StatementPayload | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [intro, setIntro] = useState<EsfIntro | null>(null)
  const [answers, setAnswers] = useState<NoteAnswers>({})
  const [extra, setExtra] = useState('')
  const [unit, setUnit] = useState<EsfUnit>('mala')
  const [preparedAt, setPreparedAt] = useState(today)
  const [employment, setEmployment] = useState('0')
  const [busy, setBusy] = useState<'save' | 'xml' | null>(null)

  const form: StatementForm | null = intro && { unit, intro, preparedAt, answers, extra }
  const save = async () => {
    if (!form) return
    await saveStatement(companyId, year, 'statement', form)
    markSaved(form)
    try {
      localStorage.removeItem(`esf:${companyId}:${year}`)
    } catch {}
  }
  const markSaved = useUnsaved(form, data?.canEdit ? save : null)

  useEffect(() => {
    let off = false
    loadStatement(companyId, year)
      .then(json => {
        if (off) return
        const s = json.saved.statement
        const draft = s ? {} : browserDraft(companyId, year)
        const u: EsfUnit = (s?.unit ?? draft.unit) === 'mikro' ? 'mikro' : 'mala'
        const i = s?.intro ?? { ...(u === 'mikro' ? json.introMikro : json.intro), ...(draft.intro ?? {}) }
        setData(json)
        setUnit(u)
        setIntro(i)
        setEmployment(String(i.employment).replace('.', ','))
        const loaded: StatementForm = {
          unit: u,
          intro: i,
          preparedAt: s?.preparedAt ?? today(),
          answers: s?.answers ?? {},
          extra: s?.extra ?? draft.notes ?? '',
        }
        setAnswers(loaded.answers)
        setExtra(loaded.extra)
        setPreparedAt(loaded.preparedAt!)
        markSaved(loaded)
      })
      .catch(e => !off && setError((e as Error).message))
    return () => {
      off = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId, year])

  /** Zmiana rodzaju jednostki podmienia standardowe teksty wprowadzenia; teksty zmienione ręcznie zostają. */
  const changeUnit = (u: EsfUnit) => {
    if (!data || !intro || u === unit) return
    const from = unit === 'mikro' ? data.introMikro : data.intro
    const to = u === 'mikro' ? data.introMikro : data.intro
    const next = { ...intro }
    for (const k of UNIT_TEXTS) if (intro[k] === from[k]) next[k] = to[k]
    setIntro(next)
    setUnit(u)
  }

  const onSave = async () => {
    setBusy('save')
    try {
      await save()
      toast.success('Zapisano dane sprawozdania')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const download = async () => {
    setBusy('xml')
    try {
      // plik powstaje z zapisanych danych, więc najpierw zapis
      if (data?.canEdit) await save()
      const res = await fetch(`/api/ksiegowosc/e-sprawozdanie?company_id=${companyId}&year=${year}&format=xml`, {
        cache: 'no-store',
      })
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Nie udało się utworzyć pliku')
      const warnings = decodeURIComponent(res.headers.get('X-Esf-Warnings') ?? '')
      const url = URL.createObjectURL(await res.blob())
      const a = document.createElement('a')
      a.href = url
      a.download =
        /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? `e-Sprawozdanie-${year}.xml`
      a.click()
      URL.revokeObjectURL(url)
      toast.success('Pobrano e-Sprawozdanie finansowe')
      for (const w of warnings.split(' | ').filter(Boolean)) toast.warning(w, { duration: 10000 })
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  if (error) return <p className="p-4 text-sm text-red-600">{error}</p>
  if (!data || !intro)
    return (
      <p className="p-4 text-sm text-muted-foreground">
        <Loader2 className="mr-2 inline h-4 w-4 animate-spin" />
        Wczytywanie…
      </p>
    )
  const set = <K extends keyof EsfIntro>(k: K, v: EsfIntro[K]) => setIntro({ ...intro, [k]: v })

  const ro = !data.canEdit
  const open = unanswered(unit, answers).length
  const previous = pickPrevious(data.saved.previous, data.ledgerPrevious)
  const conflicts = noteConflicts(unit, answers, data.current)
  const tooBig = overLimit(unit, data.current, intro.employment)

  return (
    <div className="space-y-4">
      <PreviousYearCard
        companyId={companyId}
        year={year}
        saved={data.saved.previous}
        hasLedger={!!data.ledgerPrevious}
        opening={data.opening}
        canEdit={data.canEdit}
        onSaved={p => {
          setData({ ...data, saved: { ...data.saved, previous: p } })
          onPreviousSaved()
        }}
      />
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">
            e-Sprawozdanie finansowe {year} (jednostka {unit === 'mikro' ? 'mikro' : 'mała'}, w złotych)
          </CardTitle>
          <CardDescription>
            {unit === 'mikro'
              ? 'Plik XML w strukturze MF SFJMIZ(2): informacje ogólne, bilans i rachunek zysków i strat w układzie dla jednostek mikro (załącznik nr 4 do ustawy o rachunkowości) z ksiąg, z porównaniem do roku poprzedniego, oraz informacje uzupełniające do bilansu.'
              : 'Plik XML w strukturze MF SFJMAZ(2): wprowadzenie, bilans i rachunek zysków i strat (wariant porównawczy) z ksiąg, z porównaniem do roku poprzedniego, oraz informacja dodatkowa.'}{' '}
            Plik podpisuje zarząd (podpis kwalifikowany albo profil zaufany) i składa się go w e-KRS (spółki z KRS) albo
            u Szefa KAS. Termin sporządzenia: 31 marca.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-xs text-muted-foreground">Rodzaj jednostki:</span>
            <Button
              size="sm"
              variant={unit === 'mikro' ? 'default' : 'outline'}
              disabled={ro}
              onClick={() => changeUnit('mikro')}
            >
              Mikro
            </Button>
            <Button
              size="sm"
              variant={unit === 'mala' ? 'default' : 'outline'}
              disabled={ro}
              onClick={() => changeUnit('mala')}
            >
              Mała
            </Button>
            <span className="text-xs text-muted-foreground">
              O uproszczeniach dla jednostki mikro i małej decyduje organ zatwierdzający, np. zgromadzenie wspólników.
              Wzór uchwały jest w zakładce{' '}
              <button type="button" className="underline" onClick={onGoToKrs}>
                Zatwierdzenie i KRS
              </button>
              .
            </span>
          </div>
          {tooBig && (
            <p className="flex items-start gap-2 text-sm text-amber-700 dark:text-amber-400">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              {unit === 'mikro'
                ? 'Ten rok przekracza co najmniej dwa z trzech limitów jednostki mikro: 2 mln грн aktywów, 4 mln грн przychodów, 10 etatów. Sprawdź też rok poprzedni.'
                : 'Ten rok przekracza co najmniej dwa z trzech limitów jednostki małej: 33 mln грн aktywów, 66 mln грн przychodów, 50 etatów. Sprawdź też rok poprzedni. Pliku dla większych jednostek program jeszcze nie robi.'}
            </p>
          )}
          {data.missing.length > 0 && (
            <p className="flex flex-wrap items-center gap-2 text-sm text-amber-700">
              <AlertTriangle className="h-4 w-4" /> Brakuje: {data.missing.join(', ')}. Adres (województwo, powiat,
              gmina) wpiszesz w zakładce{' '}
              <button type="button" className="underline" onClick={onGoToJpk}>
                JPK_KR_PD
              </button>
              , formę prawną w danych firmy.
            </p>
          )}
          <div className="grid gap-3 md:grid-cols-2">
            <div>
              <Label className="text-xs">Zastosowane uproszczenia (P_4)</Label>
              <Textarea
                disabled={ro}
                aria-label="Zastosowane uproszczenia (P_4)"
                rows={3}
                value={intro.simplifications}
                onChange={e => set('simplifications', e.target.value)}
              />
            </div>
            <div>
              <Label className="text-xs">Metody wyceny aktywów i pasywów (P_6A)</Label>
              <Textarea
                disabled={ro}
                aria-label="Metody wyceny aktywów i pasywów (P_6A)"
                rows={3}
                value={intro.valuation}
                onChange={e => set('valuation', e.target.value)}
              />
            </div>
            <div>
              <Label className="text-xs">Ustalenie wyniku finansowego (P_6B)</Label>
              <Textarea
                disabled={ro}
                aria-label="Ustalenie wyniku finansowego (P_6B)"
                rows={2}
                value={intro.result}
                onChange={e => set('result', e.target.value)}
              />
            </div>
            <div>
              <Label className="text-xs">Sposób sporządzenia sprawozdania (P_6C)</Label>
              <Textarea
                disabled={ro}
                aria-label="Sposób sporządzenia sprawozdania (P_6C)"
                rows={2}
                value={intro.statements}
                onChange={e => set('statements', e.target.value)}
              />
            </div>
          </div>
          <div className="flex flex-wrap items-end gap-4">
            <div className="w-44">
              <Label className="text-xs">Średnie zatrudnienie (etaty)</Label>
              <Input
                disabled={ro}
                aria-label="Średnie zatrudnienie (etaty)"
                inputMode="decimal"
                value={employment}
                onChange={e => {
                  setEmployment(e.target.value)
                  set('employment', Math.max(0, Number(e.target.value.replace(',', '.')) || 0))
                }}
              />
            </div>
            <div className="w-44">
              <Label className="text-xs">Data sporządzenia</Label>
              <Input
                disabled={ro}
                aria-label="Data sporządzenia"
                type="date"
                value={preparedAt}
                onChange={e => setPreparedAt(e.target.value)}
              />
            </div>
            <label className="flex items-center gap-2 pb-2 text-sm">
              <Switch disabled={ro} checked={intro.audited} onCheckedChange={v => set('audited', v)} /> podlega badaniu
              biegłego rewidenta
            </label>
            <label className="flex items-center gap-2 pb-2 text-sm">
              <Switch disabled={ro} checked={!intro.goingConcern} onCheckedChange={v => set('goingConcern', !v)} />{' '}
              sporządzone bez założenia kontynuacji działalności
            </label>
          </div>
          <div>
            <Label className="text-xs">Zagrożenia kontynuacji działalności (puste = brak)</Label>
            <Textarea
              disabled={ro}
              aria-label="Zagrożenia kontynuacji działalności (puste = brak)"
              rows={2}
              value={intro.threats ?? ''}
              onChange={e => set('threats', e.target.value || null)}
            />
          </div>
          <StatementNotesForm
            unit={unit}
            answers={answers}
            extra={extra}
            assetsText={data.assetsText}
            disabled={ro}
            onAnswers={setAnswers}
            onExtra={setExtra}
          />
          {conflicts.map(c => (
            <p key={c} className="flex items-start gap-2 text-sm text-amber-700 dark:text-amber-400">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {c}
            </p>
          ))}
          {!previous && data.saved.previous?.source !== 'none' && (
            <p className="flex items-start gap-2 text-sm text-amber-700 dark:text-amber-400">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> Brakuje danych za rok poprzedni – uzupełnij kartę
              powyżej.
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {!ro && (
              <Button variant="outline" onClick={onSave} disabled={!!busy}>
                {busy === 'save' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Zapisz
              </Button>
            )}
            <Button onClick={download} disabled={!!busy || data.missing.length > 0 || open > 0}>
              {busy === 'xml' ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Download className="mr-2 h-4 w-4" />
              )}{' '}
              Pobierz e-Sprawozdanie (XML)
            </Button>
            {open > 0 && (
              <span className="text-xs text-muted-foreground">Najpierw odpowiedz na pytania, zostało: {open}</span>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            Kwoty bierzemy z zaksięgowanych dowodów (bez bufora i bez dekretu ZAM), więc najpierw zamknij rok. Rachunek
            przepływów i zestawienie zmian w kapitale nie są wymagane od jednostek mikro i małych.
          </p>
        </CardContent>
      </Card>
    </div>
  )
}
