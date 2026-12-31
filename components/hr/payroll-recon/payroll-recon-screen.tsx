'use client'

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronDown,
  ChevronRight,
  Download,
  FileSpreadsheet,
  Loader2,
  Printer,
  Scale,
  Trash2,
  Upload,
} from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { api } from '@/lib/http/client'
import { buildXlsx } from '@/lib/export/xlsx-write'
import { readImportFile } from '@/lib/import/read-file'
import { parseLedger, type ReconPersonResult, type ReconTotals } from '@/lib/hr/payroll-recon/core'
import { demandLetterHtml, reconSheetRows, RECON_WIDTHS } from '@/lib/hr/payroll-recon/export'
import { fmtDate, fmtMoney, fmtPeriod, LEDGER, PR, type MarkStatus } from '@/lib/hr/payroll-recon/texts'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Checkbox } from '@/components/ui/checkbox'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { todayInCountry } from '@/lib/today'

interface Mark {
  person_key: string
  status: MarkStatus
  amount: number | null
  note: string | null
  updated_at: string
}
interface ImportRow {
  id: string
  name: string
  row_count: number
  date_from: string | null
  date_to: string | null
  created_at: string
}
interface Data {
  people: ReconPersonResult[]
  totals: ReconTotals
  marks: Mark[]
  imports: ImportRow[]
}

const monthNow = () => todayInCountry().slice(0, 7)
const monthShift = (m: string, d: number) => {
  const [y, mm] = m.split('-').map(Number)
  const t = new Date(Date.UTC(y, mm - 1 + d, 1))
  return t.toISOString().slice(0, 7)
}
const diffClass = (v: number) => (v > 0.004 ? 'text-red-700' : v < -0.004 ? 'text-amber-700' : 'text-emerald-700')

/** Kadry → „Rozliczenie wypłat”: należne z list ↔ wypłaty, nadpłaty do zwrotu i niedopłaty. */
export function PayrollReconScreen() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const [source, setSource] = useState('misk')
  const [from, setFrom] = useState(monthShift(monthNow(), -11))
  const [to, setTo] = useState(monthNow())
  const [data, setData] = useState<Data | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [onlyDiff, setOnlyDiff] = useState(true)
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<Set<string>>(new Set())
  const [markFor, setMarkFor] = useState<{ p: ReconPersonResult; status: MarkStatus } | null>(null)
  const [letterFor, setLetterFor] = useState<ReconPersonResult | null>(null)
  const [uploading, setUploading] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    if (!companyId) return
    setLoading(true)
    setError(null)
    try {
      const qs = new URLSearchParams({ companyId, source })
      if (source === 'misk') {
        qs.set('from', from)
        qs.set('to', to)
      }
      setData(await api<Data>(`/api/hr/payroll-recon?${qs}`))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [companyId, source, from, to])

  useEffect(() => {
    void load()
  }, [load])

  const marks = useMemo(() => new Map((data?.marks ?? []).map(m => [m.person_key, m])), [data])
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return (data?.people ?? []).filter(
      p =>
        (!onlyDiff || Math.abs(p.diff) >= 0.005 || p.unassigned.length > 0) &&
        (!needle || p.name.toLowerCase().includes(needle)),
    )
  }, [data, onlyDiff, q])

  const heading =
    source === 'misk'
      ? `${fmtPeriod(from)} – ${fmtPeriod(to)}`
      : (data?.imports.find(i => `import:${i.id}` === source)?.name ?? PR.sourceImport)

  const onFile = async (file: File) => {
    if (!companyId) return
    setUploading(true)
    try {
      const read = await readImportFile(file)
      if (read.kind !== 'table') throw new Error(PR.uploadHint)
      let parsed
      try {
        parsed = parseLedger(read.rows, LEDGER)
      } catch {
        throw new Error(PR.noColumns)
      }
      if (!parsed.people.length) throw new Error(PR.noColumns)
      const { id } = await api<{ id: string }>('/api/hr/payroll-recon', {
        method: 'POST',
        body: JSON.stringify({
          action: 'import',
          companyId,
          name: file.name,
          rows: parsed.rows,
          people: parsed.people,
        }),
      })
      toast.success(PR.uploaded(parsed.rows, parsed.people.length))
      setSource(`import:${id}`)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setUploading(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const removeImport = async (id: string) => {
    if (!companyId || !window.confirm(PR.deleteImportConfirm)) return
    try {
      await api('/api/hr/payroll-recon', {
        method: 'POST',
        body: JSON.stringify({ action: 'deleteImport', companyId, id }),
      })
      if (source === `import:${id}`) setSource('misk')
      else void load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const saveMark = async (p: ReconPersonResult, status: MarkStatus | null, note?: string) => {
    if (!companyId) return
    try {
      await api('/api/hr/payroll-recon', {
        method: 'POST',
        body: JSON.stringify({
          action: 'mark',
          companyId,
          source,
          personKey: p.key,
          status,
          amount: p.diff,
          note: note ?? null,
        }),
      })
      setMarkFor(null)
      void load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const downloadXlsx = () => {
    if (!data) return
    const m = new Map([...marks].map(([k, v]) => [k, v.status]))
    const bytes = buildXlsx({
      name: PR.title,
      rows: reconSheetRows(shown, data.totals, heading, m),
      widths: RECON_WIDTHS,
    })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(
      new Blob([bytes as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    )
    a.download = `${PR.title} ${heading.replace(/[\\/:*?"<>|]+/g, '-')}.xlsx`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 2000)
  }

  const toggle = (k: string) =>
    setOpen(s => {
      const n = new Set(s)
      if (n.has(k)) n.delete(k)
      else n.add(k)
      return n
    })

  if (!companyId) return null
  const t = data?.totals

  return (
    <div className="space-y-4">
      <div>
        <h1 className="flex items-center gap-2 text-3xl font-bold">
          <Scale className="h-7 w-7" /> {PR.title}
        </h1>
        <p className="max-w-3xl text-muted-foreground">{PR.intro}</p>
      </div>

      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 pt-6">
          <div className="min-w-[260px]">
            <Label>{PR.source}</Label>
            <Select value={source} onValueChange={setSource}>
              <SelectTrigger aria-label={PR.source}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="misk">{PR.sourceMisk}</SelectItem>
                {(data?.imports ?? []).map(i => (
                  <SelectItem key={i.id} value={`import:${i.id}`}>
                    {i.name}
                    {i.date_from ? ` (${fmtDate(i.date_from)} – ${fmtDate(i.date_to ?? '')})` : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {source === 'misk' && (
            <>
              <div>
                <Label>{PR.from}</Label>
                <Input
                  aria-label={PR.from}
                  type="month"
                  value={from}
                  max={to}
                  onChange={e => e.target.value && setFrom(e.target.value)}
                />
              </div>
              <div>
                <Label>{PR.to}</Label>
                <Input
                  aria-label={PR.to}
                  type="month"
                  value={to}
                  min={from}
                  onChange={e => e.target.value && setTo(e.target.value)}
                />
              </div>
            </>
          )}
          <Button variant="outline" onClick={() => void load()} disabled={loading}>
            {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} {PR.refresh}
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept=".xlsx,.csv"
            className="hidden"
            onChange={e => e.target.files?.[0] && void onFile(e.target.files[0])}
          />
          <Button variant="outline" onClick={() => fileRef.current?.click()} disabled={uploading}>
            {uploading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}
            {PR.upload}
          </Button>
          {source.startsWith('import:') && (
            <Button variant="ghost" onClick={() => void removeImport(source.slice(7))}>
              <Trash2 className="mr-2 h-4 w-4" /> {PR.deleteImport}
            </Button>
          )}
          <Button onClick={downloadXlsx} disabled={!data?.people.length}>
            <Download className="mr-2 h-4 w-4" /> {PR.exportXlsx}
          </Button>
        </CardContent>
        <CardContent className="pt-0 text-xs text-muted-foreground">
          {source === 'misk' ? PR.miskHint : PR.uploadHint}
        </CardContent>
      </Card>

      {error && <p className="rounded-md border border-red-300 p-3 text-sm text-red-700">{error}</p>}

      {t && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Card>
            <CardHeader className="pb-1">
              <CardDescription>{PR.totalsPeople}</CardDescription>
              <CardTitle className="text-2xl">{t.people}</CardTitle>
            </CardHeader>
          </Card>
          <Card className="border-red-200">
            <CardHeader className="pb-1">
              <CardDescription>
                {PR.totalsOver} ({t.overpaidPeople})
              </CardDescription>
              <CardTitle className="text-2xl text-red-700">{fmtMoney(t.overpaid)}</CardTitle>
            </CardHeader>
          </Card>
          <Card className="border-amber-200">
            <CardHeader className="pb-1">
              <CardDescription>
                {PR.totalsUnder} ({t.underpaidPeople})
              </CardDescription>
              <CardTitle className="text-2xl text-amber-700">{fmtMoney(t.underpaid)}</CardTitle>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader className="pb-1">
              <CardDescription>{PR.totalsUnassigned}</CardDescription>
              <CardTitle className="text-2xl">{t.unassigned}</CardTitle>
            </CardHeader>
          </Card>
        </div>
      )}

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 pb-2">
          <CardTitle className="flex items-center gap-2 text-lg">
            <FileSpreadsheet className="h-5 w-5" /> {heading}
          </CardTitle>
          <div className="flex flex-wrap items-center gap-3">
            <Input className="w-56" placeholder={PR.search} value={q} onChange={e => setQ(e.target.value)} />
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={onlyDiff} onCheckedChange={v => setOnlyDiff(!!v)} /> {PR.onlyDiff}
            </label>
          </div>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          {loading && !data ? (
            <Loader2 className="h-5 w-5 animate-spin" />
          ) : !shown.length ? (
            <p className="text-sm text-muted-foreground">{data?.people.length ? PR.noPeople : PR.empty}</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th className="py-2 pr-2">{PR.person}</th>
                  <th className="px-2 text-right">{PR.due}</th>
                  <th className="px-2 text-right">{PR.deductions}</th>
                  <th className="px-2 text-right">{PR.net}</th>
                  <th className="px-2 text-right">{PR.paid}</th>
                  <th className="px-2 text-right">{PR.diff}</th>
                  <th className="px-2">{PR.status}</th>
                </tr>
              </thead>
              <tbody>
                {shown.map(p => {
                  const m = marks.get(p.key)
                  const isOpen = open.has(p.key)
                  return (
                    <Fragment key={p.key}>
                      <tr className="cursor-pointer border-b hover:bg-muted/40" onClick={() => toggle(p.key)}>
                        <td className="py-2 pr-2 font-medium">
                          <span className="inline-flex items-center gap-1">
                            {isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                            {p.name}
                          </span>
                        </td>
                        <td className="px-2 text-right tabular-nums">{fmtMoney(p.due)}</td>
                        <td className="px-2 text-right tabular-nums">{fmtMoney(p.deductions)}</td>
                        <td className="px-2 text-right tabular-nums">{fmtMoney(p.net)}</td>
                        <td className="px-2 text-right tabular-nums">{fmtMoney(p.paid)}</td>
                        <td className={`px-2 text-right font-semibold tabular-nums ${diffClass(p.diff)}`}>
                          {fmtMoney(p.diff)}
                          <div className="text-xs font-normal">
                            {p.diff > 0.004 ? PR.overpaid : p.diff < -0.004 ? PR.underpaid : PR.even}
                          </div>
                        </td>
                        <td className="px-2" onClick={e => e.stopPropagation()}>
                          {m ? (
                            <div className="space-y-1">
                              <Badge variant="secondary">{PR.mark[m.status]}</Badge>
                              {m.note && <div className="text-xs text-muted-foreground">{m.note}</div>}
                              <Button
                                size="sm"
                                variant="link"
                                className="h-auto p-0"
                                onClick={() => void saveMark(p, null)}
                              >
                                {PR.clearMark}
                              </Button>
                            </div>
                          ) : p.diff > 0.004 ? (
                            <div className="flex flex-wrap gap-1">
                              <Button size="sm" variant="outline" onClick={() => setLetterFor(p)}>
                                <Printer className="mr-1 h-3 w-3" /> {PR.demand}
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => setMarkFor({ p, status: 'deduct_next' })}
                              >
                                {PR.deduct}
                              </Button>
                              <Button size="sm" variant="ghost" onClick={() => setMarkFor({ p, status: 'settled' })}>
                                {PR.settle}
                              </Button>
                            </div>
                          ) : Math.abs(p.diff) >= 0.005 || p.unassigned.length ? (
                            <Button size="sm" variant="ghost" onClick={() => setMarkFor({ p, status: 'settled' })}>
                              {PR.settle}
                            </Button>
                          ) : null}
                        </td>
                      </tr>
                      {isOpen && (
                        <tr className="border-b bg-muted/20">
                          <td colSpan={7} className="p-3">
                            <PersonDetails p={p} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>

      <MarkDialog value={markFor} onClose={() => setMarkFor(null)} onSave={(p, s, n) => void saveMark(p, s, n)} />
      <LetterDialog
        person={letterFor}
        company={{
          name: activeCompany?.name ?? '',
          address: [
            activeCompany?.street ?? activeCompany?.address,
            [activeCompany?.postal_code, activeCompany?.city].filter(Boolean).join(' '),
          ]
            .filter(Boolean)
            .join(', '),
          city: activeCompany?.city ?? '',
        }}
        onClose={() => setLetterFor(null)}
        onPrinted={p => void saveMark(p, 'demand_sent')}
      />
    </div>
  )
}

function PersonDetails({ p }: { p: ReconPersonResult }) {
  return (
    <div className="space-y-3">
      <table className="w-full text-xs">
        <thead>
          <tr className="text-left text-muted-foreground">
            <th className="pr-2">{PR.list}</th>
            <th className="px-2">{PR.period}</th>
            <th className="px-2">{PR.date}</th>
            <th className="px-2 text-right">{PR.net}</th>
            <th className="px-2 text-right">{PR.paid}</th>
            <th className="px-2 text-right">{PR.diff}</th>
            <th className="px-2">{PR.paid}</th>
          </tr>
        </thead>
        <tbody>
          {p.lists.map(l => (
            <tr key={l.id} className="border-t align-top">
              <td className="py-1 pr-2">{l.label}</td>
              <td className="px-2">{fmtPeriod(l.period)}</td>
              <td className="px-2">{fmtDate(l.date)}</td>
              <td className="px-2 text-right tabular-nums">{fmtMoney(l.net)}</td>
              <td className="px-2 text-right tabular-nums">{fmtMoney(l.paid)}</td>
              <td className={`px-2 text-right tabular-nums ${diffClass(l.diff)}`}>{fmtMoney(l.diff)}</td>
              <td className="px-2">
                {l.payments.map((x, i) => (
                  <div key={`${x.id}-${i}`}>
                    {fmtDate(x.date)} · {fmtMoney(x.amount)} · {x.source} · <i>{PR.how_[x.how]}</i>
                    {x.title ? <span className="text-muted-foreground"> · {x.title}</span> : null}
                  </div>
                ))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {p.unassigned.length > 0 && (
        <div>
          <div className="mb-1 text-xs font-semibold">{PR.unassignedHead}</div>
          {p.unassigned.map(u => (
            <div key={u.id} className="text-xs">
              {fmtDate(u.date)} · {fmtMoney(u.amount)} · {u.source} · <b>{PR.reason(u.reason, u.period)}</b>
              {u.title ? <span className="text-muted-foreground"> · {u.title}</span> : null}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function MarkDialog({
  value,
  onClose,
  onSave,
}: {
  value: { p: ReconPersonResult; status: MarkStatus } | null
  onClose: () => void
  onSave: (p: ReconPersonResult, s: MarkStatus, note: string) => void
}) {
  const [note, setNote] = useState('')
  useEffect(() => setNote(''), [value])
  return (
    <Dialog open={!!value} onOpenChange={o => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {value ? `${PR.mark[value.status]}: ${value.p.name} (${fmtMoney(value.p.diff)})` : ''}
          </DialogTitle>
        </DialogHeader>
        {value?.status === 'deduct_next' && <p className="text-sm text-amber-700">{PR.deductHint}</p>}
        <Label>{PR.note}</Label>
        <Textarea aria-label={PR.note} value={note} onChange={e => setNote(e.target.value)} maxLength={1000} />
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {PR.cancel}
          </Button>
          <Button onClick={() => value && onSave(value.p, value.status, note)}>{PR.save}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function LetterDialog({
  person,
  company,
  onClose,
  onPrinted,
}: {
  person: ReconPersonResult | null
  company: { name: string; address: string; city: string }
  onClose: () => void
  onPrinted: (p: ReconPersonResult) => void
}) {
  const [place, setPlace] = useState('')
  const [account, setAccount] = useState('')
  const [days, setDays] = useState(14)
  const [consent, setConsent] = useState(true)
  useEffect(() => {
    if (person && !place) setPlace(company.city)
  }, [person, company.city, place])
  const print = () => {
    if (!person) return
    const html = demandLetterHtml({
      person,
      company,
      place: place || company.city,
      date: todayInCountry(),
      account: account.trim(),
      days: Math.max(1, Math.min(90, days || 14)),
      consent,
    })
    const w = window.open('', '_blank')
    if (!w) {
      toast.error(PR.popupBlocked)
      return
    }
    w.document.open()
    w.document.write(html)
    w.document.close()
    onPrinted(person)
    onClose()
  }
  return (
    <Dialog open={!!person} onOpenChange={o => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {PR.letter.heading}
            {person ? ` – ${person.name} (${fmtMoney(person.diff)})` : ''}
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <Label>{PR.letter.place}</Label>
            <Input aria-label={PR.letter.place} value={place} onChange={e => setPlace(e.target.value)} maxLength={80} />
          </div>
          <div>
            <Label>{PR.letter.account}</Label>
            <Input
              aria-label={PR.letter.account}
              value={account}
              onChange={e => setAccount(e.target.value)}
              maxLength={60}
            />
          </div>
          <div>
            <Label>{PR.letter.deadlineDays}</Label>
            <Input
              aria-label={PR.letter.deadlineDays}
              type="number"
              min={1}
              max={90}
              value={days}
              onChange={e => setDays(Number(e.target.value))}
            />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={consent} onCheckedChange={v => setConsent(!!v)} /> {PR.letter.consent}
          </label>
          <p className="text-xs text-muted-foreground">{PR.deductHint}</p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {PR.cancel}
          </Button>
          <Button onClick={print}>
            <Printer className="mr-2 h-4 w-4" /> {PR.print}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
