'use client'

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRightCircle,
  BadgeCheck,
  CornerDownRight,
  Eye,
  FileCheck2,
  FilePlus2,
  Loader2,
  MoreHorizontal,
  PenLine,
  Scale,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/http/client'
import { openWorkerFile, uploadWorkerFile } from '@/components/hr/worker-documents'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { KT, RT } from '@/lib/hr/contracts/register-texts'
import { EMPLOYMENT_KIND_LABELS, trialTooLong } from '@/lib/hr/contracts/templates'
import {
  SHOWN_STATUSES,
  dmy,
  fixedTermUsage,
  money,
  nextContractSuggestion,
  rowEmploymentKind,
  type ContractParams,
  type EmploymentKind,
  type ShownStatus,
} from '@/lib/hr/contracts/register'
import { todayInCountry } from '@/lib/today'

interface Row {
  id: string
  worker_id: string
  parent_id: string | null
  doc_type: 'contract' | 'annex'
  kind: 'civil_law' | 'employment_contract'
  number: string | null
  status: string
  shown: ShownStatus
  start_date: string | null
  end_date: string | null
  params: ContractParams
  missing: string[]
  template_name: string | null
  legal_review: boolean
  pdf_document_id: string | null
  scan_document_id: string | null
  source: 'web' | 'whatsapp' | 'miska'
  terminated_at: string | null
  created_at: string
  worker?: { first_name: string; last_name: string; active: boolean } | null
}

const TONE: Record<ShownStatus, string> = {
  draft: 'border-slate-300 bg-slate-50 text-slate-700 dark:bg-slate-900 dark:text-slate-300',
  to_sign: 'border-amber-400 bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300',
  signed: 'border-sky-400 bg-sky-50 text-sky-800 dark:bg-sky-950/40 dark:text-sky-300',
  active: 'border-green-400 bg-green-50 text-green-800 dark:bg-green-950/40 dark:text-green-300',
  expiring: 'border-orange-400 bg-orange-50 text-orange-800 dark:bg-orange-950/40 dark:text-orange-300',
  ended: 'border-neutral-300 bg-neutral-100 text-neutral-600 dark:bg-neutral-900 dark:text-neutral-400',
}

const FILL_FIELDS: Record<'contract' | 'annex', Record<string, string[]>> = {
  contract: {
    employment_contract: ['start', 'end', 'position', 'salary', 'work_time', 'workplace', 'pesel', 'address'],
    civil_law: ['start', 'end', 'hourly_rate', 'workplace', 'pesel', 'address'],
  },
  annex: {
    employment_contract: ['position', 'salary', 'work_time', 'workplace'],
    civil_law: ['hourly_rate', 'workplace'],
  },
}

const isMoney = (k: string) => k === 'salary' || k === 'hourly_rate'
const isDate = (k: string) => k === 'start' || k === 'end'

/**
 * Rejestr umów i aneksów (Kadry → Umowy): projekt → do podpisania → podpisana → obowiązująca / wygasająca / zakończona.
 * Aneksy są pod swoją umową. Wygenerowana umowa nie staje się podpisana sama – dopiero skan albo ręczne oznaczenie.
 */
export function ContractRegister({
  companyId,
  reloadKey,
  onChanged,
}: {
  companyId: string
  reloadKey: number
  onChanged: () => void
}) {
  const [rows, setRows] = useState<Row[]>([])
  const [loading, setLoading] = useState(true)
  const [missingTable, setMissingTable] = useState(false)
  const [filter, setFilter] = useState<ShownStatus | 'all'>('all')
  const [busy, setBusy] = useState<string | null>(null)
  const [fill, setFill] = useState<{ row: Row; annex?: boolean } | null>(null)
  const [confirm, setConfirm] = useState<{ row: Row; action: 'approve' | 'sign' | 'terminate' } | null>(null)
  const [highlight, setHighlight] = useState<string | null>(null)
  const [today, setToday] = useState(() => todayInCountry())
  const fileInput = useRef<HTMLInputElement>(null)
  const scanFor = useRef<Row | null>(null)

  const load = useCallback(async () => {
    try {
      const r = await api<{ rows: Row[]; missingTable?: boolean; today?: string }>(
        `/api/hr/contracts/register?companyId=${encodeURIComponent(companyId)}`,
      )
      setRows(r.rows)
      if (r.today) setToday(r.today)
      setMissingTable(!!r.missingTable)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [companyId])

  useEffect(() => {
    load()
  }, [load, reloadKey])

  // link z MiSKi / WhatsApp: /hr/contracts?draft=<id>
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('draft')
    if (id) setHighlight(id)
  }, [])
  useEffect(() => {
    if (highlight && rows.some(r => r.id === highlight))
      document.getElementById(`reg-${highlight}`)?.scrollIntoView({ block: 'center' })
  }, [highlight, rows])

  const counts = useMemo(() => {
    const c = Object.fromEntries(SHOWN_STATUSES.map(s => [s, 0])) as Record<ShownStatus, number>
    for (const r of rows) c[r.shown]++
    return c
  }, [rows])

  // umowy z aneksami pod spodem (historia)
  const groups = useMemo(() => {
    const annexes = new Map<string, Row[]>()
    for (const r of rows) if (r.parent_id) annexes.set(r.parent_id, [...(annexes.get(r.parent_id) ?? []), r])
    const top = rows.filter(r => !r.parent_id || !rows.some(x => x.id === r.parent_id))
    const shown =
      filter === 'all'
        ? top
        : top.filter(r => r.shown === filter || (annexes.get(r.id) ?? []).some(a => a.shown === filter))
    return shown.map(r => ({
      row: r,
      annexes: (annexes.get(r.id) ?? []).sort((a, b) => a.created_at.localeCompare(b.created_at)),
    }))
  }, [rows, filter])

  const act = async (row: Row, action: 'approve' | 'sign' | 'terminate', extra: Record<string, unknown> = {}) => {
    setBusy(row.id)
    try {
      const r = await api<{ document_id?: string }>(`/api/hr/contracts/register/${row.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ company_id: companyId, action, ...extra }),
      })
      toast.success(action === 'approve' ? RT.approved : action === 'sign' ? RT.markedSigned : RT.terminated)
      if (r.document_id) await openWorkerFile(r.document_id).catch(() => {})
      await load()
      onChanged()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  // po okresie próbnym / umowie na czas określony: projekt następnej umowy z tymi samymi warunkami
  const prepareNext = async (row: Row, kind: EmploymentKind) => {
    setBusy(row.id)
    try {
      const r = await api<{ row: Row; message: string }>('/api/hr/contracts/register', {
        method: 'POST',
        body: JSON.stringify({ company_id: companyId, action: 'next', contract_id: row.id, employment_kind: kind }),
      })
      toast.success(r.message)
      await load()
      setHighlight(r.row.id)
      if (r.row.missing?.length) setFill({ row: { ...r.row, shown: 'draft' } })
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const remove = async (row: Row) => {
    setBusy(row.id)
    try {
      await api(`/api/hr/contracts/register/${row.id}?companyId=${encodeURIComponent(companyId)}`, { method: 'DELETE' })
      toast.success(RT.deleted)
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const preview = async (row: Row) => {
    setBusy(row.id)
    try {
      const res = await fetch(`/api/hr/contracts/register/${row.id}?companyId=${encodeURIComponent(companyId)}`)
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? RT.errors.pdf)
      const url = URL.createObjectURL(await res.blob())
      window.open(url, '_blank')
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const pickScan = (row: Row) => {
    scanFor.current = row
    fileInput.current?.click()
  }
  const onScan = async (file: File | undefined) => {
    const row = scanFor.current
    if (!file || !row) return
    setBusy(row.id)
    try {
      // plik trafia do dokumentów osoby; serwer przypina go do tej umowy i ustawia „podpisana”
      await uploadWorkerFile(row.worker_id, file, 'contract', true, { register_id: row.id })
      toast.success(RT.scanSaved)
      await load()
      onChanged()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
      if (fileInput.current) fileInput.current.value = ''
    }
  }

  const who = (r: Row) => (r.worker ? `${r.worker.last_name} ${r.worker.first_name}` : '—')
  const period = (r: Row) =>
    r.doc_type === 'annex'
      ? `${RT.labels.start.toLowerCase()} ${dmy(r.params.effective)}`
      : `${dmy(r.start_date) || '…'} – ${r.terminated_at ? dmy(r.terminated_at) : r.end_date ? dmy(r.end_date) : r.params.indefinite || r.params.employment_kind === 'indefinite' ? RT.indefinite : '…'}`

  const line = (r: Row, annex: boolean) => {
    const ek = annex ? null : rowEmploymentKind(r)
    const usage =
      ek === 'fixed' || (ek === 'trial' && KT.limit.countTrial) ? fixedTermUsage(rows, { ...r, kind: ek }) : null
    const over = usage && (usage.overCount || usage.overMonths)
    const next = annex ? null : nextContractSuggestion(r, rows, today)
    return (
      <TableRow key={r.id} id={`reg-${r.id}`} className={highlight === r.id ? 'bg-primary/5' : ''}>
        <TableCell className="font-medium">
          {annex ? (
            <span className="flex items-center gap-1 pl-3 text-muted-foreground">
              <CornerDownRight className="h-3.5 w-3.5" /> {who(r)}
            </span>
          ) : (
            who(r)
          )}
        </TableCell>
        <TableCell className="whitespace-nowrap">
          <div>
            {annex ? RT.docType.annex : RT.kind[r.kind]} {r.number ?? ''}
          </div>
          {ek && <div className="text-xs text-muted-foreground">{KT.kindShort[ek]}</div>}
          {over && (
            <span className="flex max-w-[16rem] items-start gap-1 whitespace-normal text-[11px] text-red-700 dark:text-red-400">
              <Scale className="mt-0.5 h-3 w-3 shrink-0" /> {KT.overLimit(usage)}
            </span>
          )}
          {r.legal_review && (
            <span
              className="flex items-center gap-1 text-[11px] text-amber-700 dark:text-amber-400"
              title={RT.legalReview}
            >
              <Scale className="h-3 w-3" /> {RT.legalReviewShort}
            </span>
          )}
        </TableCell>
        <TableCell className="whitespace-nowrap">{period(r)}</TableCell>
        <TableCell>
          <Badge variant="outline" className={TONE[r.shown]} title={RT.statusHint[r.shown]}>
            {RT.status[r.shown]}
          </Badge>
          {r.status === 'draft' && r.missing?.length > 0 && (
            <div className="mt-1 text-[11px] text-amber-700 dark:text-amber-400">
              {RT.missingBadge(r.missing.length)}
            </div>
          )}
          {next && (
            <div className="mt-1.5 max-w-[18rem] space-y-1 text-[11px] text-sky-800 dark:text-sky-300">
              <p>{next.reason === 'fixed_left' ? KT.next.fixed_left(next.usage) : KT.next[next.reason]}</p>
              <div className="flex flex-wrap gap-1">
                {next.options.map((k, i) => (
                  <Button
                    key={k}
                    size="sm"
                    variant={i === 0 ? 'default' : 'outline'}
                    className="h-6 px-2 text-[11px]"
                    disabled={busy === r.id}
                    onClick={() => prepareNext(r, k)}
                  >
                    <ArrowRightCircle className="mr-1 h-3 w-3" /> {KT.next.prepare(KT.kindShort[k])}
                  </Button>
                ))}
              </div>
            </div>
          )}
        </TableCell>
        <TableCell className="whitespace-nowrap text-xs text-muted-foreground">{RT.source[r.source]}</TableCell>
        <TableCell className="text-right">
          <div className="flex justify-end gap-1">
            {r.status === 'draft' && (
              <Button
                size="sm"
                variant={r.missing?.length ? 'outline' : 'default'}
                disabled={busy === r.id}
                onClick={() => (r.missing?.length ? setFill({ row: r }) : setConfirm({ row: r, action: 'approve' }))}
              >
                {busy === r.id ? (
                  <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                ) : r.missing?.length ? (
                  <PenLine className="mr-1 h-3.5 w-3.5" />
                ) : (
                  <BadgeCheck className="mr-1 h-3.5 w-3.5" />
                )}
                {r.missing?.length ? RT.fill : RT.approve}
              </Button>
            )}
            {r.status === 'to_sign' && (
              <Button size="sm" variant="outline" disabled={busy === r.id} onClick={() => pickScan(r)}>
                {busy === r.id ? (
                  <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Upload className="mr-1 h-3.5 w-3.5" />
                )}{' '}
                {RT.uploadScan}
              </Button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" variant="ghost" aria-label={RT.colActions}>
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => preview(r)}>
                  <Eye className="mr-2 h-4 w-4" /> {RT.preview}
                </DropdownMenuItem>
                {r.pdf_document_id && (
                  <DropdownMenuItem
                    onClick={() => openWorkerFile(r.pdf_document_id!).catch(e => toast.error((e as Error).message))}
                  >
                    <FileCheck2 className="mr-2 h-4 w-4" /> {RT.openFile}
                  </DropdownMenuItem>
                )}
                {r.scan_document_id && (
                  <DropdownMenuItem
                    onClick={() => openWorkerFile(r.scan_document_id!).catch(e => toast.error((e as Error).message))}
                  >
                    <FileCheck2 className="mr-2 h-4 w-4" /> {RT.openScan}
                  </DropdownMenuItem>
                )}
                {r.status === 'draft' && (
                  <>
                    <DropdownMenuItem onClick={() => setFill({ row: r })}>
                      <PenLine className="mr-2 h-4 w-4" /> {RT.fill}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => setConfirm({ row: r, action: 'approve' })}>
                      <BadgeCheck className="mr-2 h-4 w-4" /> {RT.approve}
                    </DropdownMenuItem>
                  </>
                )}
                {r.status === 'to_sign' && (
                  <>
                    <DropdownMenuItem onClick={() => pickScan(r)}>
                      <Upload className="mr-2 h-4 w-4" /> {RT.uploadScan}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => setConfirm({ row: r, action: 'sign' })}>
                      <PenLine className="mr-2 h-4 w-4" /> {RT.markSigned}
                    </DropdownMenuItem>
                  </>
                )}
                {!annex && r.status === 'signed' && r.shown !== 'ended' && (
                  <DropdownMenuItem onClick={() => setFill({ row: r, annex: true })}>
                    <FilePlus2 className="mr-2 h-4 w-4" /> {RT.addAnnex}
                  </DropdownMenuItem>
                )}
                {!annex && (r.status === 'signed' || r.status === 'to_sign') && r.shown !== 'ended' && (
                  <DropdownMenuItem onClick={() => setConfirm({ row: r, action: 'terminate' })}>
                    <XCircle className="mr-2 h-4 w-4" /> {RT.terminate}
                  </DropdownMenuItem>
                )}
                {r.status === 'draft' && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem className="text-red-600" onClick={() => remove(r)}>
                      <Trash2 className="mr-2 h-4 w-4" /> {RT.deleteDraft}
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </TableCell>
      </TableRow>
    )
  }

  if (missingTable) return null

  return (
    <Card>
      <CardHeader className="space-y-2">
        <CardTitle className="text-lg">
          {RT.registerTitle} ({rows.length})
        </CardTitle>
        <p className="text-sm text-muted-foreground">{RT.registerHelp}</p>
        <div className="flex flex-wrap gap-1.5">
          <Button size="sm" variant={filter === 'all' ? 'default' : 'outline'} onClick={() => setFilter('all')}>
            {RT.filterAll} ({rows.length})
          </Button>
          {SHOWN_STATUSES.map(s => (
            <Button
              key={s}
              size="sm"
              variant={filter === s ? 'default' : 'outline'}
              onClick={() => setFilter(s)}
              disabled={!counts[s]}
            >
              {RT.status[s]} ({counts[s]})
            </Button>
          ))}
        </div>
      </CardHeader>
      <CardContent>
        <input
          ref={fileInput}
          type="file"
          accept=".pdf,.jpg,.jpeg,.png,.webp"
          className="hidden"
          onChange={e => onScan(e.target.files?.[0])}
        />
        {loading ? (
          <Loader2 className="h-5 w-5 animate-spin" />
        ) : !rows.length ? (
          <p className="text-sm text-muted-foreground">{RT.empty}</p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{RT.colPerson}</TableHead>
                  <TableHead>{RT.colDocument}</TableHead>
                  <TableHead>{RT.colPeriod}</TableHead>
                  <TableHead>{RT.colStatus}</TableHead>
                  <TableHead>{RT.colSource}</TableHead>
                  <TableHead className="text-right">{RT.colActions}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {groups.map(g => (
                  <Fragment key={g.row.id}>
                    {line(g.row, false)}
                    {g.annexes.map(a => line(a, true))}
                  </Fragment>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>

      {fill && (
        <FillDialog
          companyId={companyId}
          row={fill.row}
          rows={rows}
          annex={!!fill.annex}
          onClose={() => setFill(null)}
          onSaved={async () => {
            setFill(null)
            await load()
          }}
        />
      )}

      {confirm && (
        <ConfirmDialog
          action={confirm.action}
          row={confirm.row}
          onClose={() => setConfirm(null)}
          onConfirm={async date => {
            const c = confirm
            setConfirm(null)
            await act(c.row, c.action, c.action === 'terminate' ? { date } : {})
          }}
        />
      )}
    </Card>
  )
}

function ConfirmDialog({
  action,
  row,
  onClose,
  onConfirm,
}: {
  action: 'approve' | 'sign' | 'terminate'
  row: Row
  onClose: () => void
  onConfirm: (date: string) => void
}) {
  const [date, setDate] = useState(todayInCountry())
  const title = action === 'approve' ? RT.approve : action === 'sign' ? RT.markSigned : RT.terminate
  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {row.doc_type === 'annex' ? RT.docType.annex : RT.kind[row.kind]} {row.number}
          </DialogDescription>
        </DialogHeader>
        {action === 'approve' && (
          <div className="space-y-2 text-sm">
            <p>{RT.approveConfirm}</p>
            {row.legal_review && (
              <p className="flex items-start gap-1.5 text-amber-700 dark:text-amber-400">
                <Scale className="mt-0.5 h-4 w-4 shrink-0" /> {RT.legalReview}
              </p>
            )}
          </div>
        )}
        {action === 'sign' && <p className="text-sm">{RT.markSignedConfirm}</p>}
        {action === 'terminate' && (
          <div className="space-y-1.5">
            <Label>{RT.terminateDate}</Label>
            <Input aria-label={RT.terminateDate} type="date" value={date} onChange={e => setDate(e.target.value)} />
          </div>
        )}
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose}>
            {RT.cancel}
          </Button>
          <Button onClick={() => onConfirm(date)} disabled={action === 'terminate' && !date}>
            {title}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Uzupełnienie projektu albo nowy aneks (tylko zmieniane pola). */
function FillDialog({
  companyId,
  row,
  rows,
  annex,
  onClose,
  onSaved,
}: {
  companyId: string
  row: Row
  rows: Row[]
  annex: boolean
  onClose: () => void
  onSaved: () => void
}) {
  const fields = FILL_FIELDS[annex || row.doc_type === 'annex' ? 'annex' : 'contract'][row.kind]
  const p = annex ? ({} as ContractParams) : row.params
  const [v, setV] = useState<Record<string, string>>(() =>
    Object.fromEntries(fields.map(k => [k, String((p as Record<string, unknown>)[k] ?? '')])),
  )
  const [effective, setEffective] = useState(annex ? '' : String(row.params.effective ?? ''))
  const [end, setEnd] = useState(annex ? '' : String(row.params.end ?? ''))
  const [indefinite, setIndefinite] = useState(annex ? false : !!row.params.indefinite)
  const [saving, setSaving] = useState(false)
  const isAnnexForm = annex || row.doc_type === 'annex'
  // umowa o pracę: rodzaj (okres próbny / czas określony / nieokreślony) zamiast samego „na czas nieokreślony”
  const withKind = !isAnnexForm && row.kind === 'employment_contract'
  const [kind, setKind] = useState<EmploymentKind>(() => rowEmploymentKind(row) ?? 'indefinite')
  const pickKind = (k: EmploymentKind) => {
    setKind(k)
    setIndefinite(k === 'indefinite')
  }
  const trialLong = withKind && kind === 'trial' && !!v.start && !!v.end && trialTooLong(v.start, v.end)
  const usage =
    withKind && (kind === 'fixed' || (kind === 'trial' && KT.limit.countTrial)) && v.start && v.end
      ? fixedTermUsage(rows, { ...row, start_date: v.start, end_date: v.end, terminated_at: null, kind })
      : null
  const over = usage && (usage.overCount || usage.overMonths)

  const num = (s: string) => {
    const n = Number(s.replace(/\s/g, '').replace(',', '.'))
    return Number.isFinite(n) && n > 0 ? n : null
  }

  const save = async () => {
    const params: Record<string, unknown> = {}
    for (const k of fields) {
      if (isDate(k)) continue
      const val = v[k]?.trim()
      if (!val) continue
      params[k] = isMoney(k) ? num(val) : val
    }
    if (isAnnexForm) {
      params.effective = effective || null
      if (indefinite) params.indefinite = true
      else if (end) params.end = end
    } else {
      if (v.start) params.start = v.start
      if (indefinite) params.indefinite = true
      else if (v.end) params.end = v.end
      if (withKind) params.employment_kind = kind
    }
    if (trialLong) return void toast.error(KT.trialTooLong)
    setSaving(true)
    try {
      if (annex) {
        if (!effective) throw new Error(RT.errors.annexEmpty)
        await api('/api/hr/contracts/register', {
          method: 'POST',
          body: JSON.stringify({ company_id: companyId, action: 'annex', contract_id: row.id, params }),
        })
        toast.success(RT.annexCreated)
      } else {
        await api(`/api/hr/contracts/register/${row.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ company_id: companyId, action: 'fill', params }),
        })
        toast.success(RT.filled)
      }
      onSaved()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={o => !o && !saving && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{annex ? RT.annexTitle : RT.fillTitle}</DialogTitle>
          <DialogDescription>
            {RT.kind[row.kind]} {row.number}
            {annex ? ` – ${RT.annexHelp}` : ''}
          </DialogDescription>
        </DialogHeader>
        {!annex && row.missing?.length > 0 && (
          <p className="text-sm text-amber-700 dark:text-amber-400">
            {RT.errors.stillMissing(row.missing.map(m => RT.fields[m] ?? m).join(', '))}
          </p>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          {withKind && (
            <div className="space-y-1.5 sm:col-span-2">
              <Label>{KT.kindLabel}</Label>
              <Select value={kind} onValueChange={x => pickKind(x as EmploymentKind)}>
                <SelectTrigger aria-label={KT.kindLabel}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(EMPLOYMENT_KIND_LABELS) as EmploymentKind[]).map(k => (
                    <SelectItem key={k} value={k}>
                      {EMPLOYMENT_KIND_LABELS[k]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                {kind === 'trial' ? KT.trialHint : kind === 'fixed' ? KT.fixedHint : KT.indefiniteHint}
              </p>
              {trialLong && <p className="text-xs text-red-700 dark:text-red-400">{KT.trialTooLong}</p>}
              {usage && (
                <p className={`text-xs ${over ? 'text-red-700 dark:text-red-400' : 'text-muted-foreground'}`}>
                  {over ? KT.overLimit(usage) : KT.usage(usage)}
                </p>
              )}
            </div>
          )}
          {isAnnexForm && (
            <div className="space-y-1.5">
              <Label>{RT.annexEffective}</Label>
              <Input
                aria-label={RT.annexEffective}
                type="date"
                value={effective}
                onChange={e => setEffective(e.target.value)}
              />
            </div>
          )}
          {fields
            .filter(k => !(isAnnexForm && isDate(k)))
            .map(k => (
              <div
                key={k}
                className={k === 'workplace' || k === 'address' ? 'space-y-1.5 sm:col-span-2' : 'space-y-1.5'}
              >
                <Label>{RT.labels[k]}</Label>
                {k === 'end' ? (
                  <Input
                    type="date"
                    value={v.end}
                    disabled={indefinite}
                    onChange={e => setV(x => ({ ...x, end: e.target.value }))}
                  />
                ) : (
                  <Input
                    type={isDate(k) ? 'date' : 'text'}
                    inputMode={isMoney(k) ? 'decimal' : undefined}
                    value={v[k]}
                    onChange={e => setV(x => ({ ...x, [k]: e.target.value }))}
                    placeholder={
                      isMoney(k) && Number((row.params as Record<string, unknown>)[k]) > 0
                        ? money(Number((row.params as Record<string, unknown>)[k]))
                        : undefined
                    }
                  />
                )}
              </div>
            ))}
          {isAnnexForm && (
            <div className="space-y-1.5">
              <Label>{RT.annexEnd}</Label>
              <Input
                aria-label={RT.annexEnd}
                type="date"
                value={end}
                disabled={indefinite}
                onChange={e => setEnd(e.target.value)}
              />
            </div>
          )}
          {!withKind && (
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <Checkbox checked={indefinite} onCheckedChange={c => setIndefinite(c === true)} /> {RT.annexIndefinite}
            </label>
          )}
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={saving}>
            {RT.cancel}
          </Button>
          <Button onClick={save} disabled={saving}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} {RT.save}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
