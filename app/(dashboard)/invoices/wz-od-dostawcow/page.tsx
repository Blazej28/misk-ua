'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { Loader2, PackageCheck, PenLine, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { api } from '@/lib/http/client'
import { WzEditor } from '@/components/purchases/wz-editor'
import { WzReport } from '@/components/purchases/wz-report'
import { WzApproveList } from '@/components/purchases/wz-approve-list'
import { useApp } from '@/lib/context'
import { useFileDrop } from '@/lib/files/use-file-drop'
import { WZ_LOCALE, WZ_T as T } from '@/lib/purchases/wz-texts'
import { todayInCountry } from '@/lib/today'

const STATE_VARIANT = { open: 'outline', to_approve: 'default', settled: 'secondary' } as const
const money = (n: number) => n.toLocaleString(WZ_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })

interface NoteRow {
  id: string
  number: string
  issue_date: string | null
  supplier_name: string | null
  invoice_id: string | null
  invoice: { id: string; invoice_number: string; wz_applied_at: string | null; wz_status: string | null } | null
  state: 'open' | 'to_approve' | 'settled'
  net_value: number | null
  lines_total: number
  lines_assigned: number
  created_by_name: string | null
}

const thisMonth = () => todayInCountry().slice(0, 7)
const lastMonths = (n: number) => {
  const out: string[] = []
  const d = new Date()
  d.setUTCDate(1)
  for (let i = 0; i < n; i++) {
    out.push(d.toISOString().slice(0, 7))
    d.setUTCMonth(d.getUTCMonth() - 1)
  }
  return out
}

export default function WzFromSuppliersPage() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const [tab, setTab] = useState('list')
  const [month, setMonth] = useState<string>('all')
  const [reportMonth, setReportMonth] = useState<string>(thisMonth())
  const [status, setStatus] = useState('all')
  const [rows, setRows] = useState<NoteRow[] | null>(null)
  const [ownOnly, setOwnOnly] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [manualNo, setManualNo] = useState('')
  const [openId, setOpenId] = useState<string | null>(null)
  const [reportKey, setReportKey] = useState(0)
  const fileRef = useRef<HTMLInputElement>(null)

  // Link z powiadomienia „WZ bez faktury” (?status=open) albo do zakładki (?tab=approve)
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search)
    const st = sp.get('status')
    if (st && ['open', 'to_approve', 'settled', 'unassigned'].includes(st)) setStatus(st)
    const t = sp.get('tab')
    if (t && ['list', 'approve', 'report'].includes(t)) setTab(t)
  }, [])

  const load = useCallback(() => {
    if (!companyId) return
    const qs = new URLSearchParams({ companyId, status, ...(month !== 'all' ? { month } : {}) })
    api<{ notes: NoteRow[]; ownOnly: boolean }>(`/api/purchases/wz?${qs}`)
      .then(r => {
        setRows(r.notes)
        setOwnOnly(r.ownOnly)
      })
      .catch(e => {
        setRows([])
        toast.error((e as Error).message)
      })
  }, [companyId, month, status])

  useEffect(() => {
    setRows(null)
    load()
  }, [load])

  const upload = async (files: File[]) => {
    if (!companyId || !files.length) return
    setUploading(true)
    try {
      for (const f of files) {
        const fd = new FormData()
        fd.append('companyId', companyId)
        fd.append('file', f)
        const res = await fetch('/api/purchases/wz', { method: 'POST', body: fd })
        const json = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(json.error || `${res.status}`)
        if (json.readError) toast.warning(T.readFailed(json.readError))
        else toast.success(T.created)
        const info = T.linkedInfo(json.linked ?? 0, json.applied ?? 0)
        if (info) toast.success(info)
        if (files.length === 1) setOpenId(json.id)
      }
      load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setUploading(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }
  const closeEditor = useCallback(() => setOpenId(null), [])
  const drop = useFileDrop(files => void upload(files), { disabled: uploading })

  const addManual = async () => {
    if (!companyId) return
    if (!manualNo.trim()) {
      toast.error(T.errNumber)
      return
    }
    try {
      const r = await api<{ id: string }>('/api/purchases/wz', {
        method: 'POST',
        body: JSON.stringify({ companyId, number: manualNo, lines: [] }),
      })
      setManualNo('')
      setOpenId(r.id)
      load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  if (!companyId) return <div className="p-6 text-center text-muted-foreground">—</div>

  return (
    <div className="mx-auto max-w-6xl space-y-4 p-4 md:p-6" {...drop.bind}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold">
            <PackageCheck className="h-6 w-6" /> {T.pageTitle}
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{T.pageDesc}</p>
        </div>
      </div>

      <Card className={drop.dragging ? 'border-primary ring-2 ring-primary/40' : ''}>
        <CardContent className="flex flex-wrap items-center gap-3 pt-6">
          <input
            ref={fileRef}
            type="file"
            accept="application/pdf,image/jpeg,image/png,image/webp"
            multiple
            className="hidden"
            onChange={e => void upload([...(e.target.files ?? [])])}
          />
          <Button disabled={uploading} onClick={() => fileRef.current?.click()}>
            {uploading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}
            {uploading ? T.reading : T.addPhoto}
          </Button>
          <div className="flex items-center gap-2">
            <Input
              className="w-48"
              placeholder={T.fNumber}
              value={manualNo}
              maxLength={80}
              onChange={e => setManualNo(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && void addManual()}
            />
            <Button variant="outline" onClick={() => void addManual()}>
              <PenLine className="mr-2 h-4 w-4" /> {T.addManual}
            </Button>
          </div>
          <span className="text-xs text-muted-foreground">{T.dropHint}</span>
        </CardContent>
      </Card>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="list">{T.tabList}</TabsTrigger>
          {!ownOnly && <TabsTrigger value="approve">{T.tabApprove}</TabsTrigger>}
          {!ownOnly && <TabsTrigger value="report">{T.tabReport}</TabsTrigger>}
        </TabsList>

        <TabsContent value="list" className="space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <Select value={month} onValueChange={setMonth}>
              <SelectTrigger className="w-44">
                <SelectValue placeholder={T.month} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{T.allMonths}</SelectItem>
                {lastMonths(18).map(m => (
                  <SelectItem key={m} value={m}>
                    {m}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger className="w-60">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{T.filterAll}</SelectItem>
                <SelectItem value="open">{T.filterOpen}</SelectItem>
                <SelectItem value="to_approve">{T.filterToApprove}</SelectItem>
                <SelectItem value="settled">{T.filterSettled}</SelectItem>
                <SelectItem value="unassigned">{T.filterUnassigned}</SelectItem>
              </SelectContent>
            </Select>
            {ownOnly && <span className="text-xs text-muted-foreground">{T.ownOnlyInfo}</span>}
          </div>
          {!rows ? (
            <div className="flex justify-center py-10">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : rows.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">{T.empty}</p>
          ) : (
            <div className="rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{T.colNumber}</TableHead>
                    <TableHead>{T.colDate}</TableHead>
                    <TableHead>{T.colSupplier}</TableHead>
                    <TableHead>{T.colLines}</TableHead>
                    <TableHead className="text-right">{T.colValue}</TableHead>
                    <TableHead>{T.colInvoice}</TableHead>
                    <TableHead>{T.colState}</TableHead>
                    <TableHead>{T.colAddedBy}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map(r => {
                    const full = r.lines_total > 0 && r.lines_assigned === r.lines_total
                    return (
                      <TableRow key={r.id} className="cursor-pointer" onClick={() => setOpenId(r.id)}>
                        <TableCell className="font-medium text-primary">{r.number || T.noNumber}</TableCell>
                        <TableCell className="whitespace-nowrap">{r.issue_date ?? ''}</TableCell>
                        <TableCell>{r.supplier_name ?? ''}</TableCell>
                        <TableCell>
                          <Badge variant={full ? 'secondary' : 'destructive'}>
                            {r.lines_assigned} / {r.lines_total}
                          </Badge>
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-right tabular-nums">
                          {r.net_value != null ? money(r.net_value) : ''}
                        </TableCell>
                        <TableCell onClick={e => e.stopPropagation()}>
                          {r.invoice ? (
                            <Link href={`/ksef/${r.invoice.id}`} className="text-primary hover:underline">
                              {r.invoice.invoice_number}
                            </Link>
                          ) : (
                            <span className="text-xs text-muted-foreground">{T.waitingInvoice}</span>
                          )}
                        </TableCell>
                        <TableCell>
                          <Badge variant={STATE_VARIANT[r.state] ?? 'outline'} className="whitespace-nowrap">
                            {T.state[r.state] ?? r.state}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">{r.created_by_name ?? ''}</TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </TabsContent>

        {!ownOnly && (
          <TabsContent value="approve" className="space-y-3">
            {tab === 'approve' && <WzApproveList companyId={companyId} />}
          </TabsContent>
        )}

        {!ownOnly && (
          <TabsContent value="report" className="space-y-3">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">{T.tabReport}</CardTitle>
                <CardDescription className="flex items-center gap-2">
                  {T.month}:
                  <Select value={reportMonth} onValueChange={setReportMonth}>
                    <SelectTrigger className="h-8 w-36">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {lastMonths(18).map(m => (
                        <SelectItem key={m} value={m}>
                          {m}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </CardDescription>
              </CardHeader>
              <CardContent>
                {tab === 'report' && (
                  <WzReport key={reportKey} companyId={companyId} month={reportMonth} onOpenNote={setOpenId} />
                )}
              </CardContent>
            </Card>
          </TabsContent>
        )}
      </Tabs>

      <WzEditor
        noteId={openId}
        onClose={closeEditor}
        onSaved={() => {
          load()
          setReportKey(k => k + 1)
        }}
      />
    </div>
  )
}
