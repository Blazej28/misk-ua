'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import {
  ChevronDown,
  ChevronUp,
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  Lightbulb,
  Lock,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Textarea } from '@/components/ui/textarea'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { useApp } from '@/lib/context'
import { runPlan } from '@/lib/file-analysis/engine'
import { autoFlatten, briefOf, readAnalysisFiles, ANALYSIS_ACCEPT, MAX_ANALYSIS_FILES } from '@/lib/file-analysis/read'
import { downloadBytes, resultToCsv, resultToPdf, resultToXlsx, safeName } from '@/lib/file-analysis/export'
import { takePendingAnalysis } from '@/lib/file-analysis/handoff'
import { detectKind, KIND_LABEL, suggestFor } from '@/lib/file-analysis/suggest'
import { clearAnalysis, loadAnalysis, saveAnalysis, savedKey } from '@/lib/file-analysis/saved'
import { FA, FA_EXAMPLES, FA_LABELS, FA_LOCALE, stepLabel } from '@/lib/file-analysis/texts'
import type { DataTable, Plan, RunResult, Value } from '@/lib/file-analysis/types'

const PREVIEW_ROWS = 200

function fmt(v: Value): string {
  if (v === null || v === undefined) return ''
  if (typeof v === 'number')
    return Number.isInteger(v) ? v.toLocaleString(FA_LOCALE) : v.toLocaleString(FA_LOCALE, { maximumFractionDigits: 2 })
  if (typeof v === 'boolean') return v ? '✓' : ''
  return v
}

function DataGrid({ columns, rows, boldLast }: { columns: string[]; rows: Value[][]; boldLast?: boolean }) {
  return (
    <div className="max-h-[480px] overflow-auto rounded-md border">
      <table className="w-full border-collapse text-xs">
        <thead className="sticky top-0 bg-muted">
          <tr>
            {columns.map((c, i) => (
              <th key={i} className="whitespace-nowrap border-b px-2 py-1.5 text-left font-semibold">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, ri) => (
            <tr
              key={ri}
              className={
                boldLast && ri === rows.length - 1 ? 'border-t-2 font-semibold' : 'odd:bg-background even:bg-muted/30'
              }
            >
              {columns.map((_, ci) => (
                <td
                  key={ci}
                  className={`max-w-[320px] truncate whitespace-nowrap px-2 py-1 ${typeof r[ci] === 'number' ? 'text-right tabular-nums' : ''}`}
                  title={typeof r[ci] === 'string' ? (r[ci] as string) : undefined}
                >
                  {fmt(r[ci])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

interface Attempt {
  instruction: string
  plan: Plan
}

export function FileAnalysis() {
  const { activeCompany, currentUser } = useApp()
  const companyId = activeCompany?.id ?? null
  const storeKey = companyId && currentUser?.id ? savedKey(currentUser.id, companyId) : null
  const params = useSearchParams()
  const inputRef = useRef<HTMLInputElement>(null)
  const [tables, setTables] = useState<DataTable[]>([])
  const [loading, setLoading] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const [instruction, setInstruction] = useState('')
  const [refine, setRefine] = useState('')
  const [phase, setPhase] = useState<'idle' | 'planning' | 'computing'>('idle')
  const [attempt, setAttempt] = useState<Attempt | null>(null)
  const [result, setResult] = useState<RunResult | null>(null)
  const [question, setQuestion] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [sheet, setSheet] = useState(0)
  const [showSteps, setShowSteps] = useState(false)
  const autoRun = useRef<string | null>(null)
  /** klucz (osoba + firma), dla którego wczytano już zapis z przeglądarki – dopiero wtedy zapisujemy zmiany */
  const [restoredKey, setRestoredKey] = useState<string | null>(null)
  const [savedUntil, setSavedUntil] = useState<number | null>(null)
  const [saveFailed, setSaveFailed] = useState(false)

  const addFiles = useCallback(
    async (list: File[]) => {
      if (!list.length) return
      setLoading(true)
      setError(null)
      try {
        const room = MAX_ANALYSIS_FILES - new Set(tables.map(t => t.name.split(' – ')[0])).size
        // wydruk listy płac (np. sPrint) od razu rozkładany na jeden wiersz na listę
        const read = (await readAnalysisFiles(list.slice(0, Math.max(0, room)), tables.length + 1)).map(t =>
          autoFlatten(t, FA_LABELS),
        )
        if (!read.length) throw new Error(FA.errEmpty)
        setTables(prev => [...prev, ...read])
        setResult(null)
        setAttempt(null)
      } catch (e) {
        const m = e instanceof Error ? e.message : ''
        if (m.startsWith('too_big:')) toast.error(FA.errTooBig(m.slice(8)))
        else if (m.startsWith('old_format:')) toast.error(FA.errOldFormat(m.slice(11)))
        else if (m.startsWith('bad_type:')) toast.error(FA.errBadType(m.slice(9)))
        else if (m.startsWith('not_excel:')) toast.error(FA.errNotExcel(m.slice(10)))
        else if (m.startsWith('not_text:')) toast.error(FA.errNotText(m.slice(9)))
        else toast.error(m || FA.errRead)
      } finally {
        setLoading(false)
      }
    },
    [tables],
  )

  // Plik przekazany z czatu MiSKI (spinacz + „porównaj…”) – od razu wczytaj i wykonaj polecenie
  useEffect(() => {
    if (params.get('z') !== 'miska') return
    const p = takePendingAnalysis()
    if (!p) return
    setInstruction(p.instruction)
    autoRun.current = p.instruction
    void addFiles(p.files)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Powrót na ekran: wczytaj pliki, polecenie i wynik zapamiętane w tej przeglądarce (do doby)
  useEffect(() => {
    if (!storeKey || storeKey === restoredKey) return
    let off = false
    const switched = restoredKey !== null
    // plik z czatu MiSKI zaczyna nową analizę – stary zapis zostanie nadpisany
    if (!switched && params.get('z') === 'miska') {
      setRestoredKey(storeKey)
      return
    }
    void loadAnalysis(storeKey).then(saved => {
      if (off) return
      if (saved) {
        setTables(saved.tables)
        setInstruction(saved.instruction)
        setRefine(saved.refine)
        setAttempt(saved.attempt)
        setResult(saved.result)
        setSheet(saved.sheet)
        setSavedUntil(saved.until)
      } else if (switched) {
        setTables([])
        setInstruction('')
        setRefine('')
        setAttempt(null)
        setResult(null)
        setSavedUntil(null)
      }
      setQuestion(null)
      setError(null)
      setRestoredKey(storeKey)
    })
    return () => {
      off = true
    }
  }, [storeKey, restoredKey, params])

  // Każda zmiana odnawia dobę pamięci; pusty ekran = nic nie trzymamy
  useEffect(() => {
    if (!storeKey || restoredKey !== storeKey) return
    const t = setTimeout(() => {
      if (!tables.length && !instruction.trim()) {
        void clearAnalysis(storeKey)
        setSavedUntil(null)
      } else
        void saveAnalysis(storeKey, { tables, instruction, refine, attempt, result, sheet }).then(until => {
          setSavedUntil(until)
          setSaveFailed(until === null)
        })
    }, 700)
    return () => clearTimeout(t)
  }, [storeKey, restoredKey, tables, instruction, refine, attempt, result, sheet])

  const clearAll = () => {
    setTables([])
    setInstruction('')
    setRefine('')
    setAttempt(null)
    setResult(null)
    setQuestion(null)
    setError(null)
    setSavedUntil(null)
    if (storeKey) void clearAnalysis(storeKey)
  }

  const tableName = useCallback(
    (id: string) => {
      const t = tables.find(x => x.id === id)
      return t ? `${t.id} „${t.name}”` : id
    },
    [tables],
  )

  const execute = useCallback(
    async (text: string, previous: Plan | null) => {
      if (!companyId) return
      if (!tables.length) return toast.error(FA.errNoFiles)
      if (text.trim().length < 2) return toast.error(FA.errNoInstruction)
      setPhase('planning')
      setError(null)
      setQuestion(null)
      const briefs = tables.map(t => briefOf(t))
      const ask = async (prev: Plan | null, err: string | null): Promise<Plan> => {
        const r = await fetch('/api/analiza-plikow/plan', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            company_id: companyId,
            instruction: text,
            tables: briefs,
            previous: prev,
            error: err,
          }),
        })
        const d = (await r.json().catch(() => ({}))) as { plan?: Plan; error?: string }
        if (!r.ok || !d.plan) throw new Error(FA.errAi)
        return d.plan
      }
      try {
        let plan = await ask(previous, null)
        if (plan.question && !plan.steps.length) {
          setQuestion(plan.question)
          setPhase('idle')
          return
        }
        setPhase('computing')
        await new Promise(r => setTimeout(r, 30)) // pozwól odświeżyć ekran przed liczeniem
        let res: RunResult
        try {
          res = runPlan(plan, tables, FA_LABELS)
        } catch (e) {
          // jedna poprawka: AI dostaje opis błędu (np. zła nazwa kolumny) i układa plan jeszcze raz
          setPhase('planning')
          plan = await ask(plan, e instanceof Error ? e.message : String(e))
          setPhase('computing')
          await new Promise(r => setTimeout(r, 30))
          res = runPlan(plan, tables, FA_LABELS)
        }
        setAttempt({ instruction: text, plan })
        setResult(res)
        setSheet(0)
        setRefine('')
      } catch (e) {
        const m = e instanceof Error ? e.message : String(e)
        setError(m === FA.errAi ? m : `${FA.errRun} ${m}`)
      } finally {
        setPhase('idle')
      }
    },
    [companyId, tables],
  )

  // auto-uruchomienie polecenia z czatu po wczytaniu pliku
  useEffect(() => {
    if (autoRun.current && tables.length && companyId) {
      const text = autoRun.current
      autoRun.current = null
      void execute(text, null)
    }
  }, [tables, companyId, execute])

  const download = async (format: 'xlsx' | 'csv' | 'pdf') => {
    if (!result || !attempt) return
    const base = safeName(attempt.plan.title || FA.result)
    try {
      if (format === 'xlsx')
        downloadBytes(
          resultToXlsx(result.sheets),
          `${base}.xlsx`,
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        )
      else if (format === 'csv') downloadBytes(resultToCsv(result.sheets), `${base}.csv`, 'text/csv;charset=utf-8')
      else {
        const [regular, bold] = await Promise.all(
          ['regular', 'bold'].map(w =>
            fetch(`/api/analiza-plikow/czcionka?w=${w}`).then(r => {
              if (!r.ok) throw new Error('font')
              return r.arrayBuffer()
            }),
          ),
        )
        const pdf = await resultToPdf(
          result.sheets,
          attempt.plan.title || FA.result,
          { regular: new Uint8Array(regular), bold: new Uint8Array(bold) },
          {
            page: FA.pdfPage,
            generated: FA.pdfGenerated(new Date().toLocaleDateString(FA_LOCALE)),
          },
          FA_LOCALE,
        )
        downloadBytes(pdf, `${base}.pdf`, 'application/pdf')
      }
    } catch {
      toast.error(FA.errRead)
    }
  }

  const removeTable = (id: string) => {
    setTables(prev => prev.filter(t => t.id !== id))
    setResult(null)
    setAttempt(null)
  }

  const busy = phase !== 'idle' || loading
  const current = result?.sheets[Math.min(sheet, (result?.sheets.length ?? 1) - 1)]
  const suggestions = useMemo(() => suggestFor(tables), [tables])
  const kinds = useMemo(() => new Map(tables.map(t => [t.id, detectKind(t)])), [tables])
  const examples = useMemo(
    () => FA_EXAMPLES.filter(e => !e.files || e.files <= Math.max(2, tables.length)),
    [tables.length],
  )

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-4 md:p-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold">
          <FileSpreadsheet className="h-6 w-6 text-emerald-700 dark:text-emerald-400" />
          {FA.title}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">{FA.subtitle}</p>
        <p className="mt-2 flex items-start gap-1.5 text-xs text-muted-foreground">
          <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {FA.privacy}
        </p>
      </div>

      {/* 1. Pliki */}
      <Card>
        <CardContent className="space-y-3 p-4">
          <div
            role="button"
            tabIndex={0}
            onClick={() => inputRef.current?.click()}
            onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && inputRef.current?.click()}
            onDragOver={e => {
              e.preventDefault()
              e.stopPropagation()
              setDragOver(true)
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={e => {
              e.preventDefault()
              e.stopPropagation()
              setDragOver(false)
              void addFiles(Array.from(e.dataTransfer.files))
            }}
            className={`flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed px-4 ${tables.length ? 'py-4' : 'py-10'} text-center transition ${dragOver ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/30' : 'hover:bg-muted/40'}`}
          >
            {loading ? (
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            ) : (
              <Upload className="h-6 w-6 text-muted-foreground" />
            )}
            <div className="mt-2 text-sm font-medium">{tables.length ? FA.addMore : FA.drop}</div>
            <div className="text-xs text-muted-foreground">{FA.dropHint}</div>
            <input
              ref={inputRef}
              type="file"
              multiple
              accept={ANALYSIS_ACCEPT}
              className="hidden"
              onChange={e => {
                void addFiles(Array.from(e.target.files ?? []))
                e.target.value = ''
              }}
            />
          </div>

          {tables.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span>
                {saveFailed
                  ? FA.notSaved
                  : savedUntil
                    ? FA.savedUntil(
                        new Date(savedUntil).toLocaleString(FA_LOCALE, {
                          day: 'numeric',
                          month: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        }),
                      )
                    : null}
              </span>
              <Button variant="ghost" size="sm" className="h-7 px-2" onClick={clearAll} disabled={busy}>
                <Trash2 className="mr-1 h-3.5 w-3.5" />
                {FA.clearAll}
              </Button>
            </div>
          )}

          {tables.map(t => (
            <div key={t.id} className="rounded-md border">
              <div className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
                <Badge variant="secondary">{t.id}</Badge>
                <span className="font-medium">{t.name}</span>
                <span className="text-xs text-muted-foreground">
                  {FA.rows(t.rows.length)} · {FA.cols(t.columns.length)}
                  {t.columns.every(c => /^[A-Z]{1,2}$/.test(c)) ? ` · ${FA.noHeader}` : ''}
                  {t.flattened ? ` · ${FA.flattened}` : ''}
                  {!t.flattened && kinds.get(t.id) !== 'generic' ? ` · ${FA.kind(KIND_LABEL[kinds.get(t.id)!])}` : ''}
                </span>
                {t.safety?.map(n => (
                  <Badge
                    key={n}
                    variant="outline"
                    title={FA.safetyTitle}
                    className="gap-1 border-amber-400 text-amber-800 dark:text-amber-300"
                  >
                    <ShieldCheck className="h-3 w-3" />
                    {FA.safety[n]}
                  </Badge>
                ))}
                <div className="ml-auto flex gap-1">
                  <Button variant="ghost" size="sm" onClick={() => setOpen(open === t.id ? null : t.id)}>
                    {FA.preview}
                    {open === t.id ? <ChevronUp className="ml-1 h-4 w-4" /> : <ChevronDown className="ml-1 h-4 w-4" />}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => removeTable(t.id)} aria-label={FA.remove}>
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              </div>
              {open === t.id && (
                <div className="px-3 pb-3">
                  <DataGrid columns={t.columns} rows={t.rows.slice(0, 8)} />
                </div>
              )}
            </div>
          ))}
        </CardContent>
      </Card>

      {/* 2. Polecenie */}
      <Card>
        <CardContent className="space-y-3 p-4">
          {suggestions.length > 0 && (
            <div className="space-y-2 rounded-md border border-emerald-300 bg-emerald-50/60 p-3 dark:border-emerald-800 dark:bg-emerald-950/20">
              <div className="flex items-center gap-1.5 text-sm font-semibold">
                <Lightbulb className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
                {FA.suggestTitle}
              </div>
              <div className="text-xs text-muted-foreground">{FA.suggestHint}</div>
              <div className="flex flex-wrap gap-2">
                {suggestions.map(sg => (
                  <Button
                    key={sg.prompt}
                    variant="outline"
                    size="sm"
                    className="h-auto max-w-full flex-col items-start whitespace-normal bg-background py-1.5 text-left"
                    title={sg.prompt}
                    onClick={() => {
                      setInstruction(sg.prompt)
                      void execute(sg.prompt, null)
                    }}
                    disabled={busy || !companyId}
                  >
                    <span className="flex items-center font-medium">
                      <Sparkles className="mr-1.5 h-3.5 w-3.5 shrink-0 text-emerald-700 dark:text-emerald-400" />
                      {sg.label}
                    </span>
                    {sg.finding && (
                      <span className="text-xs font-normal text-amber-800 dark:text-amber-300">{sg.finding}</span>
                    )}
                  </Button>
                ))}
              </div>
            </div>
          )}
          <div className="text-sm font-semibold">{FA.examplesTitle}</div>
          <div className="flex flex-wrap gap-2">
            {examples.map(e => (
              <Button
                key={e.label}
                variant="outline"
                size="sm"
                className="h-auto py-1.5"
                onClick={() => setInstruction(e.prompt)}
                disabled={busy}
              >
                <Sparkles className="mr-1.5 h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
                {e.label}
              </Button>
            ))}
          </div>
          <label className="block text-sm font-semibold" htmlFor="fa-instruction">
            {FA.instructionLabel}
          </label>
          <Textarea
            id="fa-instruction"
            value={instruction}
            onChange={e => setInstruction(e.target.value)}
            placeholder={FA.instructionPlaceholder}
            rows={3}
            maxLength={2000}
            onKeyDown={e => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void execute(instruction, null)
            }}
          />
          <div className="flex items-center gap-3">
            <Button onClick={() => void execute(instruction, null)} disabled={busy || !tables.length || !companyId}>
              {phase !== 'idle' ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Wand2 className="mr-2 h-4 w-4" />
              )}
              {phase === 'planning' ? FA.running : phase === 'computing' ? FA.computing : FA.run}
            </Button>
            {!tables.length && <span className="text-xs text-muted-foreground">{FA.errNoFiles}</span>}
          </div>
          {question && (
            <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-800 dark:bg-amber-950/30">
              <div className="font-semibold">{FA.question}</div>
              <div className="mt-1 whitespace-pre-line">{question}</div>
            </div>
          )}
          {error && (
            <div className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-800 dark:border-red-800 dark:bg-red-950/30 dark:text-red-200">
              {error}
            </div>
          )}
        </CardContent>
      </Card>

      {/* 3. Wynik */}
      {result && attempt && current && (
        <Card>
          <CardContent className="space-y-4 p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold">{attempt.plan.title || FA.result}</h2>
                <p className="mt-1 max-w-3xl text-sm">
                  <span className="font-medium">{FA.whatDone}: </span>
                  {attempt.plan.explanation}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {(['xlsx', 'pdf', 'csv'] as ('xlsx' | 'pdf' | 'csv')[])
                  .sort((a, b) => (a === attempt.plan.format ? -1 : b === attempt.plan.format ? 1 : 0))
                  .map((f, i) => (
                    <Button
                      key={f}
                      variant={i === 0 ? 'default' : 'outline'}
                      size="sm"
                      onClick={() => void download(f)}
                    >
                      {f === 'pdf' ? <FileText className="mr-1.5 h-4 w-4" /> : <Download className="mr-1.5 h-4 w-4" />}
                      {f === 'xlsx' ? FA.downloadXlsx : f === 'csv' ? FA.downloadCsv : FA.downloadPdf}
                    </Button>
                  ))}
              </div>
            </div>

            <div className="flex flex-wrap gap-x-5 gap-y-1 rounded-md bg-muted/40 px-3 py-2 text-sm">
              <span>{FA.rowsInResult(result.stats.rows)}</span>
              {result.sheets.length > 1 && <span>{FA.sheets(result.sheets.length)}</span>}
              {Object.entries(result.stats.statuses ?? {}).map(([k, n]) => (
                <span key={k}>
                  {k}: <b>{n}</b>
                </span>
              ))}
              {result.stats.sums.map(s => (
                <span key={s.col}>
                  {FA.sumOf(
                    s.col,
                    s.sum.toLocaleString(FA_LOCALE, {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    }),
                  )}
                </span>
              ))}
              {result.warnings.map(w => {
                const [k, n] = w.split(':')
                return (
                  <span key={w} className="text-amber-700 dark:text-amber-300">
                    {k === 'dedupe'
                      ? FA.dedupeWarn(Number(n))
                      : k === 'lookup_unused'
                        ? FA.lookupUnusedWarn(Number(n))
                        : k === 'lookup_ambiguous'
                          ? FA.lookupAmbiguousWarn(Number(n))
                          : FA.lookupWarn(Number(n))}
                  </span>
                )
              })}
            </div>

            {result.sheets.length > 1 && (
              <div className="flex max-h-24 flex-wrap gap-1 overflow-auto">
                {result.sheets.map((s, i) => (
                  <Button key={i} size="sm" variant={i === sheet ? 'secondary' : 'ghost'} onClick={() => setSheet(i)}>
                    {s.name} ({s.rows.length})
                  </Button>
                ))}
              </div>
            )}
            <DataGrid
              columns={current.columns}
              rows={current.rows.slice(0, PREVIEW_ROWS)}
              boldLast={current.totalRow && current.rows.length <= PREVIEW_ROWS}
            />
            {current.rows.length > PREVIEW_ROWS && (
              <p className="text-xs text-muted-foreground">{FA.previewLimit(PREVIEW_ROWS)}</p>
            )}

            <div>
              <button
                type="button"
                className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                onClick={() => setShowSteps(v => !v)}
              >
                {showSteps ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                {FA.steps}
              </button>
              {showSteps && (
                <ol className="mt-2 list-decimal space-y-0.5 pl-5 text-xs text-muted-foreground">
                  <li>{tableName(attempt.plan.start)}</li>
                  {attempt.plan.steps.map((s, i) => (
                    <li key={i}>{stepLabel(s, tableName)}</li>
                  ))}
                </ol>
              )}
            </div>

            <div className="space-y-2 border-t pt-3">
              <div className="text-sm font-semibold">{FA.refine}</div>
              <div className="flex gap-2">
                <Input
                  value={refine}
                  onChange={e => setRefine(e.target.value)}
                  placeholder={FA.refinePlaceholder}
                  maxLength={1000}
                  onKeyDown={e => {
                    if (e.key === 'Enter' && refine.trim()) void execute(refine, attempt.plan)
                  }}
                />
                <Button
                  variant="secondary"
                  disabled={busy || !refine.trim()}
                  onClick={() => void execute(refine, attempt.plan)}
                >
                  {FA.refineRun}
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => {
                    setResult(null)
                    setAttempt(null)
                    setInstruction('')
                  }}
                >
                  <RotateCcw className="mr-1.5 h-4 w-4" />
                  {FA.startOver}
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
