'use client'

import { KSEF_ENABLED } from '@/lib/country/ua/pl-only'

import { APP_LOCALE } from '@/lib/country'
import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, CheckCircle2, CloudDownload, FileUp, Loader2, Undo2, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { api } from './api'
import { readImportFile, type ReadResult } from '@/lib/import/read-file'
import { isDocumentFile } from '@/lib/import/read-documents'
import { takePendingImport } from '@/lib/import/pending-files'
import { looksLikeRetention } from '@/lib/import/invoice-pdf'
import { OnlyAppSetting } from './only-app-setting'
import { RetentionPicker, invoiceKeyOf } from './import-retention'
import { useModuleEnabled } from '@/lib/use-company-access'
import { analyzeTable, buildFromTable, DATASET_LABEL, FIELDS, type TableAnalysis } from '@/lib/import/tabular'
import type { ImportDataset, ImportInvoice, ParsedImport } from '@/lib/import/types'
import { InfoTip } from '@/components/personal/info-tip'
import { NC_LINK, NC_T } from '@/lib/invoicing/numbering-check-texts'

interface ImportResult {
  batch_id: string
  dry_run: boolean
  total: number
  added: number
  updated: number
  duplicates: Array<{ ref: string; reason: string }>
  invalid: Array<{ ref: string; reason: string }>
  payments?: number
  retentions?: number
  retention_total?: number
  completed?: Array<{ ref: string; reason: string }>
  /** Kontrola ciągłości numeracji po imporcie faktur */
  numbering?: { gaps: number; duplicates: number; possible: number }
}
type Results = Partial<Record<ImportDataset, ImportResult>>

const CHUNK = 200
const fmtMoney = (n: number, cur = 'UAH') =>
  n.toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) +
  (cur === 'UAH' ? ' грн' : ` ${cur}`)
const fmtDate = (d: string | null) => (d ? new Date(d + 'T12:00:00').toLocaleDateString(APP_LOCALE) : '—')
const plural = (n: number, one: string, few: string, many: string) =>
  `${n} ${n === 1 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? few : many}`

const NOUN: Record<ImportDataset, [string, string, string]> = {
  invoices: ['faktura', 'faktury', 'faktur'],
  contractors: ['kontrahent', 'kontrahentów', 'kontrahentów'],
  products: ['produkt', 'produkty', 'produktów'],
}
const count = (ds: ImportDataset, n: number) => plural(n, ...NOUN[ds])

/** Wysyła dane w paczkach i sumuje wyniki. */
async function send(
  companyId: string,
  dataset: ImportDataset,
  items: unknown[],
  opts: { dryRun: boolean; batchId: string; format: string; fileName: string },
): Promise<ImportResult> {
  const total: ImportResult = {
    batch_id: opts.batchId,
    dry_run: opts.dryRun,
    total: 0,
    added: 0,
    updated: 0,
    duplicates: [],
    invalid: [],
  }
  for (let i = 0; i < items.length; i += CHUNK) {
    const r = await api<ImportResult>('/api/invoicing/import', {
      method: 'POST',
      body: JSON.stringify({
        company_id: companyId,
        dataset,
        items: items.slice(i, i + CHUNK),
        dry_run: opts.dryRun,
        batch_id: opts.batchId,
        source_format: opts.format,
        file_name: opts.fileName,
        // Kontrola numeracji raz, po ostatniej paczce (inaczej paczki dają fałszywe luki)
        check_numbering: !opts.dryRun && dataset === 'invoices' && i + CHUNK >= items.length,
      }),
    })
    if (r.numbering) total.numbering = r.numbering
    total.total += r.total
    total.added += r.added
    total.updated += r.updated
    total.duplicates.push(...r.duplicates)
    total.invalid.push(...r.invalid)
    if (r.payments !== undefined) {
      total.payments = (total.payments ?? 0) + r.payments
      total.retentions = (total.retentions ?? 0) + (r.retentions ?? 0)
      total.retention_total = Math.round(((total.retention_total ?? 0) + (r.retention_total ?? 0)) * 100) / 100
      total.completed = [...(total.completed ?? []), ...(r.completed ?? [])]
    }
  }
  return total
}

export function ImportWizard({ companyId, companyNip }: { companyId: string; companyNip?: string | null }) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  /** Faktury częściowo zapłacone: czy pozostała kwota to kaucja (klucz: numer|data) */
  const [retention, setRetention] = useState<Record<string, boolean>>({})
  // Moduł kaucji wyłączony: reszta po wpłacie to zwykła niedopłata, bez pytania o kaucje.
  const retentionOn = useModuleEnabled(companyId, 'retention')
  const [fileName, setFileName] = useState<string | null>(null)
  const [reading, setReading] = useState(false)
  const [readError, setReadError] = useState<string | null>(null)
  const [read, setRead] = useState<ReadResult | null>(null)
  const [analysis, setAnalysis] = useState<TableAnalysis | null>(null)
  const [withContractors, setWithContractors] = useState(true)
  const [checking, setChecking] = useState(false)
  const [check, setCheck] = useState<Results | null>(null)
  const [importing, setImporting] = useState(false)
  const [done, setDone] = useState<Results | null>(null)
  const [batchId, setBatchId] = useState<string>('')

  const reset = () => {
    setFileName(null)
    setRead(null)
    setAnalysis(null)
    setReadError(null)
    setCheck(null)
    setDone(null)
    setProgress(null)
    setRetention({})
    if (inputRef.current) inputRef.current.value = ''
  }

  const onFiles = async (list: FileList | File[] | null | undefined) => {
    const files = Array.from(list ?? [])
    if (!files.length) return
    if (files.some(f => isDocumentFile(f.name))) {
      reset()
      setFileName(files.length === 1 ? files[0].name : `${files.length} plików (${files[0].name}…)`)
      setReading(true)
      try {
        const { readInvoiceDocuments } = await import('@/lib/import/read-documents')
        const parsed = await readInvoiceDocuments(files, companyNip ?? null, (done, total) =>
          setProgress({ done, total }),
        )
        setRead({ kind: 'jpk', parsed })
        // Domyślnie: niewielka reszta po wpłacie to kaucja
        const r: Record<string, boolean> = {}
        for (const inv of parsed.invoices)
          if (looksLikeRetention(inv.payment, inv.gross_amount)) r[invoiceKeyOf(inv)] = true
        setRetention(r)
        setBatchId(crypto.randomUUID())
      } catch (e) {
        setReadError(e instanceof Error ? e.message : 'Nie udało się odczytać plików')
      } finally {
        setReading(false)
        setProgress(null)
      }
      return
    }
    return onFile(files[0])
  }

  const onFile = async (file: File | undefined) => {
    if (!file) return
    reset()
    setFileName(file.name)
    setReading(true)
    try {
      const r = await readImportFile(file)
      setRead(r)
      if (r.kind === 'table') setAnalysis(analyzeTable(r.rows))
      setBatchId(crypto.randomUUID())
    } catch (e) {
      setReadError(e instanceof Error ? e.message : 'Nie udało się odczytać pliku')
    } finally {
      setReading(false)
    }
  }

  const parsed: ParsedImport | null = useMemo(() => {
    if (!read) return null
    if (read.kind === 'jpk') return read.parsed
    if (!analysis) return null
    return buildFromTable(read.rows, analysis, read.format)
  }, [read, analysis])

  // Co wysyłamy: faktury (+ nabywcy z faktur, jeśli zaznaczone), kontrahenci, produkty
  const payload = useMemo(() => {
    if (!parsed) return [] as Array<[ImportDataset, unknown[]]>
    const out: Array<[ImportDataset, unknown[]]> = []
    const invoices: ImportInvoice[] = parsed.invoices.map(inv =>
      inv.payment
        ? {
            ...inv,
            payment: {
              ...inv.payment,
              retention_amount: retentionOn && retention[invoiceKeyOf(inv)] ? inv.payment.remaining : 0,
            },
          }
        : inv,
    )
    if (invoices.length) out.push(['invoices', invoices])
    const contractorsFromInvoices = parsed.invoices.length > 0
    if (parsed.contractors.length && (!contractorsFromInvoices || withContractors))
      out.push(['contractors', parsed.contractors])
    if (parsed.products.length) out.push(['products', parsed.products])
    return out
  }, [parsed, withContractors, retention, retentionOn])

  const changeDataset = (ds: ImportDataset) => {
    if (read?.kind !== 'table') return
    setAnalysis(analyzeTable(read.rows, ds))
    setCheck(null)
  }
  const changeColumn = (key: string, col: number) => {
    if (!analysis) return
    setAnalysis({ ...analysis, mapping: { ...analysis.mapping, [key]: col } })
    setCheck(null)
  }

  const runCheck = async () => {
    if (!parsed || !fileName) return
    setChecking(true)
    try {
      const res: Results = {}
      for (const [ds, items] of payload) {
        res[ds] = await send(companyId, ds, items, { dryRun: true, batchId, format: parsed.format, fileName })
      }
      setCheck(res)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Nie udało się sprawdzić danych')
    } finally {
      setChecking(false)
    }
  }

  const runImport = async () => {
    if (!parsed || !fileName) return
    setImporting(true)
    const res: Results = {}
    try {
      for (const [ds, items] of payload) {
        res[ds] = await send(companyId, ds, items, { dryRun: false, batchId, format: parsed.format, fileName })
      }
      setDone(res)
      toast.success('Import zakończony')
    } catch (e) {
      if (Object.keys(res).length) setDone(res)
      toast.error(e instanceof Error ? e.message : 'Import nie powiódł się')
    } finally {
      setImporting(false)
    }
  }

  const undo = async () => {
    try {
      const r = await api<{ invoices: number; contractors: number }>(
        `/api/invoicing/import?company_id=${encodeURIComponent(companyId)}&batch_id=${batchId}`,
        { method: 'DELETE' },
      )
      toast.success(`Cofnięto import: ${count('invoices', r.invoices)}, ${count('contractors', r.contractors)}`)
      reset()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Nie udało się cofnąć importu')
    }
  }

  // Pliki przekazane z okienka „Dodaj dokument” (ZIP z fakturami): czytamy od razu
  useEffect(() => {
    const files = takePendingImport()
    if (files.length) onFiles(files)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const toAdd = check ? Object.values(check).reduce((s, r) => s + (r?.added ?? 0) + (r?.updated ?? 0), 0) : 0

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2">
        <Link
          href="/settings/invoices?tab=import"
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:underline"
        >
          <ArrowLeft className="h-4 w-4" /> Ustawienia faktur
        </Link>
        <h1 className="text-3xl font-bold">
          Przenieś dane z innego programu{' '}
          <InfoTip icon="help" label="Co tu widać?">
            Fakturownia, fakturowo.pl, inFakt, wFirma i inne: faktury, kontrahenci i produkty. Duplikaty pomijamy
            automatycznie.
          </InfoTip>
        </h1>
      </div>

      {KSEF_ENABLED && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <CloudDownload className="h-5 w-5" /> Krok 1. Faktury od 1 lutego 2026 pobierz z KSeF
            </CardTitle>
            <CardDescription>
              Każda faktura wystawiona w innym programie po wejściu KSeF jest już w KSeF. Pobierz je razem z zakupami: w
              Integracje → KSeF kliknij <b>Importuj faktury</b>, potem <b>Od początku KSeF</b> i{' '}
              <b>Pobierz wszystko z okresu</b>. Numeracja faktur sama będzie kontynuowana.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button variant="outline" asChild>
              <Link href="/integrations/ksef?import=1">Przejdź do pobierania z KSeF</Link>
            </Button>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <FileUp className="h-5 w-5" /> Krok 2. Starsze faktury, kontrahenci i produkty z pliku
          </CardTitle>
          <CardDescription>
            Pobierz plik z poprzedniego programu i wgraj go poniżej. Każdy plik wgrywasz osobno.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <Tabs defaultValue="fakturowo">
            <TabsList className="flex-wrap">
              <TabsTrigger value="fakturowo">fakturowo.pl</TabsTrigger>
              <TabsTrigger value="fakturownia">Fakturownia</TabsTrigger>
              <TabsTrigger value="inne">Inny program</TabsTrigger>
            </TabsList>
            <TabsContent value="fakturowo" className="text-sm">
              <ol className="list-decimal space-y-1 pl-5">
                <li>
                  <b>Faktury z wpłatami i kaucjami:</b> na liście faktur zaznacz wszystkie (najlepiej cały okres naraz)
                  i wybierz <b>Pobierz ZIP</b>. Wgraj tutaj cały plik ZIP: odczytamy każdą fakturę, datę i kwotę
                  zapłaty, to, co zostało do zapłaty, i podpowiemy, które kwoty to kaucje. <b>Pobierz PDF</b> (jeden
                  plik) też zadziała. <b>Pobierz XML dla KSeF</b> przeniesie faktury, ale zwykle bez późniejszych wpłat.
                </li>
                <li>
                  <b>Kontrahenci:</b> <b>Raporty</b> → lista kontrahentów → <b>CSV</b> (albo Integracje → eksport
                  klientów do CSV).
                </li>
                <li>
                  <b>Produkty:</b> Integracje → eksport produktów do <b>CSV</b>.
                </li>
              </ol>
            </TabsContent>
            <TabsContent value="fakturownia" className="text-sm">
              <ol className="list-decimal space-y-1 pl-5">
                <li>
                  <b>Faktury:</b> w raportach pobierz plik <b>JPK_FA</b> za wybrany okres (najlepiej cały rok naraz).
                  Jeśli go nie ma, wyeksportuj listę faktur do Excela/CSV z widoku listy faktur.
                </li>
                <li>
                  <b>Kontrahenci:</b> lista klientów → eksport do Excela/CSV.
                </li>
                <li>
                  <b>Produkty:</b> lista produktów → eksport do Excela/CSV.
                </li>
              </ol>
            </TabsContent>
            <TabsContent value="inne" className="text-sm">
              <p>
                Każdy program do faktur w Polsce pozwala pobrać plik <b>JPK_FA</b> albo <b>JPK_V7</b> (XML). Oba wgrasz
                tutaj. Kontrahentów i produkty wyeksportuj do CSV lub Excela (.xlsx): kolumny dopasujemy sami, a w razie
                potrzeby wskażesz je ręcznie.
              </p>
            </TabsContent>
          </Tabs>

          <div
            className="flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed p-8 text-center"
            onDragOver={e => e.preventDefault()}
            onDrop={e => {
              e.preventDefault()
              onFiles(e.dataTransfer.files)
            }}
          >
            <Upload className="h-8 w-8 text-muted-foreground" />
            <p className="text-sm text-muted-foreground">
              Przeciągnij plik albo wybierz z dysku: faktury w ZIP lub PDF (także kilka PDF naraz), JPK (XML), CSV lub
              Excel (.xlsx)
            </p>
            <input
              ref={inputRef}
              type="file"
              multiple
              accept=".zip,.pdf,.xml,.csv,.txt,.xlsx,.tsv"
              className="hidden"
              onChange={e => onFiles(e.target.files)}
            />
            <Button onClick={() => inputRef.current?.click()} disabled={reading || importing}>
              {reading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileUp className="mr-2 h-4 w-4" />}
              Wybierz plik
            </Button>
            {fileName && <p className="text-xs text-muted-foreground">{fileName}</p>}
            {progress && progress.total > 1 && (
              <div className="w-full max-w-sm space-y-1">
                <div className="h-2 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full bg-primary transition-all"
                    style={{ width: `${Math.round((progress.done / progress.total) * 100)}%` }}
                  />
                </div>
                <p className="text-xs text-muted-foreground">
                  Czytam faktury: {progress.done} z {progress.total}
                </p>
              </div>
            )}
          </div>

          {readError && <p className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{readError}</p>}
        </CardContent>
      </Card>

      {read?.kind === 'table' && analysis && !done && (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Co jest w pliku?</CardTitle>
            <CardDescription>Sprawdź, czy kolumny są dobrze dopasowane. Możesz je zmienić.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <Label>Rodzaj danych</Label>
              <Select value={analysis.dataset ?? ''} onValueChange={v => changeDataset(v as ImportDataset)}>
                <SelectTrigger aria-label="Rodzaj danych" className="w-56">
                  <SelectValue placeholder="Wybierz" />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(DATASET_LABEL) as ImportDataset[]).map(ds => (
                    <SelectItem key={ds} value={ds}>
                      {DATASET_LABEL[ds][0].toUpperCase() + DATASET_LABEL[ds].slice(1)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {analysis.dataset && (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {FIELDS[analysis.dataset].map(f => (
                  <div key={f.key} className="space-y-1">
                    <Label className="text-xs">
                      {f.label}
                      {f.required && ' *'}
                    </Label>
                    <Select
                      value={String(analysis.mapping[f.key] ?? -1)}
                      onValueChange={v => changeColumn(f.key, Number(v))}
                    >
                      <SelectTrigger aria-label={`${f.label}`}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="-1">— brak —</SelectItem>
                        {analysis.headers.map((h, i) =>
                          h ? (
                            <SelectItem key={i} value={String(i)}>
                              {h}
                            </SelectItem>
                          ) : null,
                        )}
                      </SelectContent>
                    </Select>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {parsed && !done && (
        <Card>
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center gap-2 text-lg">
              Podgląd <Badge variant="secondary">{parsed.label}</Badge>
            </CardTitle>
            <CardDescription>
              {[
                parsed.invoices.length ? count('invoices', parsed.invoices.length) : null,
                parsed.contractors.length ? count('contractors', parsed.contractors.length) : null,
                parsed.products.length ? count('products', parsed.products.length) : null,
              ]
                .filter(Boolean)
                .join(', ') || 'Nie znaleziono danych do importu.'}
              {parsed.skipped.length > 0 && ` Pominięte wiersze z błędami: ${parsed.skipped.length}.`}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {parsed.warnings.map(w => (
              <p key={w} className="rounded-md bg-amber-500/10 p-3 text-sm text-amber-700 dark:text-amber-400">
                {w}
              </p>
            ))}

            {parsed.invoices.length > 0 && (
              <>
                <PreviewInvoices parsed={parsed} />
                <PaymentsOverview invoices={parsed.invoices} />
                {retentionOn &&
                  parsed.invoices.some(i => i.payment && i.payment.paid_amount > 0 && i.payment.remaining > 0.005) && (
                    <RetentionPicker
                      invoices={parsed.invoices}
                      value={retention}
                      onChange={v => {
                        setRetention(v)
                        setCheck(null)
                      }}
                    />
                  )}
                <p className="text-xs text-muted-foreground">
                  Faktury trafią na listę <b>Sprzedaż</b> w Fakturach (ze znacznikiem „import”), razem z wpłatami i
                  kaucjami. Faktur wystawionych w MiSKA pomijamy. Faktur już pobranych z KSeF nie dublujemy: uzupełnimy
                  im tylko zapłatę i kaucję, jeśli ich jeszcze nie mają.
                </p>
                {parsed.contractors.length > 0 && (
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox checked={withContractors} onCheckedChange={v => setWithContractors(!!v)} />
                    Dodaj nabywców z tych faktur do kontrahentów ({parsed.contractors.length})
                  </label>
                )}
              </>
            )}
            {parsed.invoices.length === 0 && parsed.contractors.length > 0 && <PreviewContractors parsed={parsed} />}
            {parsed.products.length > 0 && <PreviewProducts parsed={parsed} />}

            {parsed.skipped.length > 0 && (
              <details className="text-sm">
                <summary className="cursor-pointer text-muted-foreground">
                  Pominięte wiersze ({parsed.skipped.length})
                </summary>
                <ul className="mt-2 list-disc pl-5">
                  {parsed.skipped.slice(0, 50).map((s, i) => (
                    <li key={i}>
                      {s.ref}: {s.reason}
                    </li>
                  ))}
                </ul>
              </details>
            )}

            {check && <Summary results={check} dry />}

            <div className="flex flex-wrap gap-2">
              {!check ? (
                <Button onClick={runCheck} disabled={checking || payload.length === 0}>
                  {checking && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  Sprawdź duplikaty
                </Button>
              ) : (
                <Button onClick={runImport} disabled={importing || toAdd === 0}>
                  {importing && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  {toAdd === 0 ? 'Wszystko już jest w aplikacji' : `Importuj (${toAdd})`}
                </Button>
              )}
              <Button variant="ghost" onClick={reset} disabled={importing}>
                Anuluj
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {done && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <CheckCircle2 className="h-5 w-5 text-green-700 dark:text-green-400" /> Gotowe
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {done.invoices && (done.invoices.added > 0 || (done.invoices.completed?.length ?? 0) > 0) && (
              <div className="space-y-2">
                <p className="text-base font-semibold">Faktury są już przeniesione? Zaznacz to tutaj:</p>
                <OnlyAppSetting companyId={companyId} compact />
              </div>
            )}
            <Summary results={done} />
            {done.invoices?.numbering && <NumberingResult n={done.invoices.numbering} />}
            <div className="flex flex-wrap gap-2">
              <Button onClick={reset}>Wgraj kolejny plik</Button>
              {done.invoices && done.invoices.added > 0 && (
                <Button variant="outline" asChild>
                  <Link href="/invoices?tab=sales">Zobacz faktury sprzedaży</Link>
                </Button>
              )}
              {!!(done.invoices?.added || done.contractors?.added) && (
                <Button variant="ghost" onClick={undo}>
                  <Undo2 className="mr-2 h-4 w-4" /> Cofnij ten import
                </Button>
              )}
            </div>
            {done.products && done.products.added > 0 && (
              <p className="text-xs text-muted-foreground">
                Produkty dodane z pliku możesz poprawić lub usunąć na liście produktów (cofnięcie importu ich nie
                usuwa).
              </p>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  )
}

function Summary({ results, dry }: { results: Results; dry?: boolean }) {
  return (
    <div className="space-y-2 rounded-lg border p-3 text-sm">
      {(Object.keys(results) as ImportDataset[]).map(ds => {
        const r = results[ds]!
        return (
          <div key={ds}>
            <p>
              <b>{DATASET_LABEL[ds][0].toUpperCase() + DATASET_LABEL[ds].slice(1)}:</b>{' '}
              {dry ? 'nowych do dodania' : 'dodano'} {r.added}
              {r.updated > 0 && `, ${dry ? 'do uzupełnienia' : 'uzupełniono'} ${r.updated}`}
              {r.duplicates.length > 0 && `, już w aplikacji ${r.duplicates.length}`}
              {r.invalid.length > 0 && `, z błędami ${r.invalid.length}`}
            </p>
            {ds === 'invoices' && r.payments !== undefined && (r.payments > 0 || (r.retentions ?? 0) > 0) && (
              <p className="ml-4 text-muted-foreground">
                {dry ? 'Wpłaty do zapisania' : 'Zapisane wpłaty'}: {r.payments}
                {(r.retentions ?? 0) > 0 && ` · kaucje: ${r.retentions} na ${fmtMoney(r.retention_total ?? 0)}`}
              </p>
            )}
            {(r.duplicates.length > 0 || r.invalid.length > 0 || (r.completed?.length ?? 0) > 0) && (
              <details className="ml-4 text-xs text-muted-foreground">
                <summary className="cursor-pointer">Szczegóły</summary>
                <ul className="mt-1 list-disc pl-5">
                  {[...r.invalid, ...(r.completed ?? []), ...r.duplicates].slice(0, 200).map((d, i) => (
                    <li key={i}>
                      {d.ref}: {d.reason}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )
      })}
    </div>
  )
}

function PreviewInvoices({ parsed }: { parsed: ParsedImport }) {
  const rows = parsed.invoices.slice(0, 10)
  return (
    <div className="overflow-x-auto rounded-md border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Numer</TableHead>
            <TableHead>Data</TableHead>
            <TableHead>Nabywca</TableHead>
            <TableHead className="text-right">Netto</TableHead>
            <TableHead className="text-right">Brutto</TableHead>
            <TableHead className="text-right">Pozycje</TableHead>
            {parsed.invoices.some(i => i.payment) && <TableHead>Zapłata</TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map(i => (
            <TableRow key={`${i.number}-${i.issue_date}`}>
              <TableCell className="whitespace-nowrap font-medium">{i.number}</TableCell>
              <TableCell className="whitespace-nowrap">{fmtDate(i.issue_date)}</TableCell>
              <TableCell className="max-w-[240px] truncate">
                {i.counterparty_name ?? '—'}
                {i.counterparty_nip && <span className="ml-1 text-xs text-muted-foreground">{i.counterparty_nip}</span>}
              </TableCell>
              <TableCell className="whitespace-nowrap text-right tabular-nums">
                {fmtMoney(i.net_amount, i.currency)}
              </TableCell>
              <TableCell className="whitespace-nowrap text-right tabular-nums">
                {fmtMoney(i.gross_amount, i.currency)}
              </TableCell>
              <TableCell className="text-right">{i.items.length || '—'}</TableCell>
              {parsed.invoices.some(x => x.payment) && (
                <TableCell className="whitespace-nowrap text-xs">
                  {!i.payment
                    ? '—'
                    : i.payment.remaining <= 0.005
                      ? `zapłacona${i.payment.payment_date ? ` ${fmtDate(i.payment.payment_date)}` : ''}`
                      : i.payment.paid_amount > 0
                        ? `zostało ${fmtMoney(i.payment.remaining, i.currency)}`
                        : 'niezapłacona'}
                </TableCell>
              )}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {parsed.invoices.length > rows.length && (
        <p className="p-2 text-xs text-muted-foreground">…i {parsed.invoices.length - rows.length} więcej</p>
      )}
    </div>
  )
}

function PreviewContractors({ parsed }: { parsed: ParsedImport }) {
  const rows = parsed.contractors.slice(0, 10)
  return (
    <div className="overflow-x-auto rounded-md border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Nazwa</TableHead>
            <TableHead>NIP</TableHead>
            <TableHead>Adres</TableHead>
            <TableHead>E-mail</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((c, i) => (
            <TableRow key={i}>
              <TableCell className="max-w-[260px] truncate font-medium">{c.name}</TableCell>
              <TableCell className="whitespace-nowrap">{c.nip ?? c.tax_id ?? '—'}</TableCell>
              <TableCell className="max-w-[260px] truncate">
                {[c.address, [c.postal_code, c.city].filter(Boolean).join(' ')].filter(Boolean).join(', ') || '—'}
              </TableCell>
              <TableCell>{c.email ?? '—'}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {parsed.contractors.length > rows.length && (
        <p className="p-2 text-xs text-muted-foreground">…i {parsed.contractors.length - rows.length} więcej</p>
      )}
    </div>
  )
}

function PreviewProducts({ parsed }: { parsed: ParsedImport }) {
  const rows = parsed.products.slice(0, 10)
  return (
    <div className="overflow-x-auto rounded-md border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Nazwa</TableHead>
            <TableHead>J.m.</TableHead>
            <TableHead className="text-right">Cena netto</TableHead>
            <TableHead>VAT</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((p, i) => (
            <TableRow key={i}>
              <TableCell className="max-w-[320px] truncate font-medium">{p.name}</TableCell>
              <TableCell>{p.unit ?? 'szt.'}</TableCell>
              <TableCell className="text-right tabular-nums">
                {p.net_price !== null ? fmtMoney(p.net_price) : '—'}
              </TableCell>
              <TableCell>
                {p.vat_rate ? (/^\d+$/.test(p.vat_rate) ? `${p.vat_rate}%` : p.vat_rate) : '20% (domyślnie)'}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {parsed.products.length > rows.length && (
        <p className="p-2 text-xs text-muted-foreground">…i {parsed.products.length - rows.length} więcej</p>
      )}
    </div>
  )
}

function PaymentsOverview({ invoices }: { invoices: ImportInvoice[] }) {
  const withPay = invoices.filter(i => i.payment && i.gross_amount > 0)
  if (!withPay.length) return null
  const paid = withPay.filter(i => i.payment!.remaining <= 0.005)
  const partial = withPay.filter(i => i.payment!.paid_amount > 0 && i.payment!.remaining > 0.005)
  const unpaid = withPay.filter(i => i.payment!.paid_amount <= 0 && i.payment!.remaining > 0.005)
  const sum = (l: ImportInvoice[]) => l.reduce((s, i) => s + i.payment!.remaining, 0)
  return (
    <div className="grid gap-2 sm:grid-cols-3">
      <div className="rounded-lg border p-3">
        <p className="text-xs text-muted-foreground">Zapłacone w całości</p>
        <p className="text-lg font-semibold">{paid.length}</p>
      </div>
      <div className="rounded-lg border p-3">
        <p className="text-xs text-muted-foreground">Zapłacone częściowo</p>
        <p className="text-lg font-semibold">{partial.length}</p>
        {partial.length > 0 && <p className="text-xs text-muted-foreground">zostało {fmtMoney(sum(partial))}</p>}
      </div>
      <div className="rounded-lg border p-3">
        <p className="text-xs text-muted-foreground">Niezapłacone</p>
        <p className="text-lg font-semibold">{unpaid.length}</p>
        {unpaid.length > 0 && <p className="text-xs text-muted-foreground">do zapłaty {fmtMoney(sum(unpaid))}</p>}
      </div>
    </div>
  )
}

/** Wynik kontroli ciągłości numeracji po imporcie faktur. */
function NumberingResult({ n }: { n: { gaps: number; duplicates: number; possible: number } }) {
  const issues = n.gaps + n.duplicates + n.possible
  return (
    <div
      className={`rounded-md border p-3 text-sm ${issues ? 'border-amber-300 bg-amber-50 dark:bg-amber-950/30' : ''}`}
    >
      <p className="font-medium">{NC_T.cardTitle}</p>
      <p className="text-muted-foreground">
        {issues ? NC_T.cardSummary(n.gaps, n.duplicates, n.possible) : NC_T.allGood}
      </p>
      {issues > 0 && (
        <Button variant="link" className="h-auto p-0" asChild>
          <Link href={NC_LINK}>{NC_T.cardOpen}</Link>
        </Button>
      )}
    </div>
  )
}
