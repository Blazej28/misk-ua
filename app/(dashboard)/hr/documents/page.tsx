'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { Award, BellRing, CalendarClock, CheckCircle2, FileText, Files, Loader2, RotateCcw, Search } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import type { Worker } from '@/lib/hr/attendance/types'
import { api } from '@/lib/http/client'
import { openWorkerFile } from '@/components/hr/worker-documents'
import { DocumentsBulkUpload } from '@/components/hr/documents-bulk-upload'
import { KIND_LABELS, docDisplayName, expiryStatus, expiryText, isExtraKind } from '@/lib/hr/documents/kinds'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { InfoTip } from '@/components/personal/info-tip'
import { todayInCountry } from '@/lib/today'

interface Doc {
  id: string
  worker_id: string
  name: string
  kind: string
  signed: boolean
  ai_summary: string | null
  ai_actions: string[] | null
  ai_deadline: string | null
  important: boolean
  handled_at: string | null
  created_at: string
  title?: string | null
  doc_number?: string | null
  valid_until?: string | null
  replaced_by?: string | null
}

const d = (iso: string | null | undefined) => (iso ? iso.slice(0, 10).split('-').reverse().join('.') : '')
const todayIso = () => todayInCountry()

/**
 * Dokumenty kadrowe: wszystkie pliki z kartotek pracowników w jednym miejscu, z odczytem AI
 * (co to za pismo, co zrobić, do kiedy). Ważne pisma (zajęcia komornicze, wypowiedzenia, L4) są na górze,
 * dopóki ktoś nie oznaczy ich jako załatwione. Widzą je właściciel, kadry i księgowa firmy.
 */
export default function HrDocumentsPage() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const [docs, setDocs] = useState<Doc[]>([])
  const [workers, setWorkers] = useState<Worker[]>([])
  const [loading, setLoading] = useState(true)
  const [bulk, setBulk] = useState(false)
  const [kind, setKind] = useState('all')
  const [q, setQ] = useState('')
  const [focus, setFocus] = useState<string | null>(null)

  useEffect(() => {
    setFocus(new URLSearchParams(window.location.search).get('doc'))
  }, [])

  const load = useCallback(async () => {
    if (!companyId) return
    const c = encodeURIComponent(companyId)
    try {
      const [f, w] = await Promise.all([
        api<{ files: Doc[] }>(`/api/hr/attendance/documents?companyId=${c}`),
        api<{ workers: Worker[] }>(`/api/hr/attendance/workers?companyId=${c}`),
      ])
      setDocs(f.files)
      setWorkers(w.workers)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [companyId])

  useEffect(() => {
    setLoading(true)
    load()
  }, [load])

  const person = useMemo(() => new Map(workers.map(w => [w.id, `${w.last_name} ${w.first_name}`])), [workers])
  const open = docs
    .filter(x => x.important && !x.handled_at && x.kind !== 'contract' && x.kind !== 'annex')
    .sort((a, b) => (a.ai_deadline ?? '9999').localeCompare(b.ai_deadline ?? '9999'))
  const workerActive = useMemo(() => new Map(workers.map(w => [w.id, w.active])), [workers])
  // dokumenty dodatkowe aktywnych osób, które wygasły albo wygasają w ciągu 30 dni (najpilniejsze na górze)
  const expiring = docs
    .filter(x => isExtraKind(x.kind) && workerActive.get(x.worker_id))
    .map(x => ({ x, s: expiryStatus(x, todayIso()) }))
    .filter(({ s }) => s.status === 'expired' || s.status === 'expiring')
    .sort((a, b) => (a.x.valid_until ?? '').localeCompare(b.x.valid_until ?? ''))
  const list = docs.filter(
    x =>
      (kind === 'all' || x.kind === kind) &&
      (!q ||
        `${person.get(x.worker_id) ?? ''} ${x.name} ${x.ai_summary ?? ''}`.toLowerCase().includes(q.toLowerCase())),
  )

  const setHandled = async (id: string, handled: boolean) => {
    try {
      const r = await api<{ file: Doc }>('/api/hr/attendance/documents', {
        method: 'PATCH',
        body: JSON.stringify({ id, handled }),
      })
      setDocs(ds => ds.map(x => (x.id === id ? { ...x, ...r.file } : x)))
      toast.success(handled ? 'Oznaczono jako załatwione' : 'Przywrócono do obsługi')
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  const setDocKind = async (id: string, k: string) => {
    try {
      const r = await api<{ file: Doc }>('/api/hr/attendance/documents', {
        method: 'PATCH',
        body: JSON.stringify({ id, kind: k }),
      })
      setDocs(ds => ds.map(x => (x.id === id ? { ...x, ...r.file } : x)))
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  const show = (id: string) => openWorkerFile(id).catch(e => toast.error((e as Error).message))

  const Actions = ({ x }: { x: Doc }) =>
    x.ai_actions?.length ? (
      <ul className="list-disc space-y-0.5 pl-4 text-sm">
        {x.ai_actions.map((a, i) => (
          <li key={i}>{a}</li>
        ))}
      </ul>
    ) : null

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold">
            Dokumenty kadrowe{' '}
            <InfoTip icon="help" label="Co tu widać?">
              Wszystkie dokumenty z kartotek pracowników. Program rozpoznaje pismo i podpowiada, co z nim zrobić.
            </InfoTip>
          </h1>
        </div>
        <Button onClick={() => setBulk(true)} disabled={!companyId}>
          <Files className="mr-2 h-4 w-4" /> Dodaj dokumenty
        </Button>
      </div>

      {open.length > 0 && (
        <Card className="border-amber-300 dark:border-amber-900">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-lg">
              <BellRing className="h-5 w-5 text-amber-700 dark:text-amber-400" /> Do obsługi ({open.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {open.map(x => {
              const late = x.ai_deadline && x.ai_deadline < todayIso()
              return (
                <div
                  key={x.id}
                  className={`space-y-2 rounded-lg border p-3 ${focus === x.id ? 'ring-2 ring-amber-400' : ''}`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-medium">
                        {KIND_LABELS[x.kind] ?? 'Dokument'}: {person.get(x.worker_id) ?? 'osoba usunięta'}
                      </p>
                      {x.ai_summary && <p className="text-sm text-muted-foreground">{x.ai_summary}</p>}
                    </div>
                    <div className="flex items-center gap-2">
                      {x.ai_deadline && (
                        <Badge
                          variant="outline"
                          className={
                            late
                              ? 'border-red-400 text-red-700 dark:text-red-400'
                              : 'border-amber-400 text-amber-700 dark:text-amber-400'
                          }
                        >
                          <CalendarClock className="mr-1 h-3 w-3" /> {late ? 'termin minął' : 'termin'}{' '}
                          {d(x.ai_deadline)}
                        </Badge>
                      )}
                    </div>
                  </div>
                  <Actions x={x} />
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" onClick={() => show(x.id)}>
                      <FileText className="mr-1 h-4 w-4" /> Otwórz plik
                    </Button>
                    <Button size="sm" onClick={() => setHandled(x.id, true)}>
                      <CheckCircle2 className="mr-1 h-4 w-4" /> Załatwione
                    </Button>
                  </div>
                </div>
              )
            })}
          </CardContent>
        </Card>
      )}

      {expiring.length > 0 && (
        <Card className="border-amber-300 dark:border-amber-900">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-lg">
              <Award className="h-5 w-5 text-amber-700 dark:text-amber-400" /> Ważność badań i uprawnień (
              {expiring.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="divide-y">
            {expiring.map(({ x, s }) => (
              <div key={x.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div className="min-w-0">
                  <Link className="font-medium hover:underline" href={`/hr/attendance?tab=workers&edit=${x.worker_id}`}>
                    {person.get(x.worker_id) ?? 'osoba usunięta'}
                  </Link>
                  <span className="text-sm text-muted-foreground">
                    {' '}
                    · {docDisplayName(x)}
                    {x.doc_number ? ` nr ${x.doc_number}` : ''}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <Badge
                    variant="outline"
                    className={
                      s.status === 'expired'
                        ? 'border-red-400 text-red-700 dark:text-red-400'
                        : 'border-amber-400 text-amber-700 dark:text-amber-400'
                    }
                  >
                    {expiryText(s, x.valid_until)}
                  </Badge>
                  <Button size="sm" variant="outline" asChild>
                    <Link href={`/hr/attendance?tab=workers&edit=${x.worker_id}`}>Odnów w kartotece</Link>
                  </Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
          <CardTitle className="text-lg">Wszystkie dokumenty ({list.length})</CardTitle>
          <div className="flex flex-wrap gap-2">
            <div className="relative">
              <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                className="h-9 w-56 pl-8"
                placeholder="Szukaj osoby lub pisma"
                value={q}
                onChange={e => setQ(e.target.value)}
              />
            </div>
            <Select value={kind} onValueChange={setKind}>
              <SelectTrigger className="h-9 w-52">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Wszystkie rodzaje</SelectItem>
                {Object.entries(KIND_LABELS).map(([k, l]) => (
                  <SelectItem key={k} value={k}>
                    {l}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardHeader>
        <CardContent>
          {loading ? (
            <Loader2 className="h-5 w-5 animate-spin" />
          ) : !list.length ? (
            <p className="py-6 text-center text-muted-foreground">
              {docs.length
                ? 'Nic nie pasuje do filtra.'
                : 'Brak dokumentów. Kliknij „Dodaj dokumenty” i wybierz pliki: program sam przypisze je do pracowników.'}
            </p>
          ) : (
            <div className="divide-y">
              {list.map(x => (
                <div
                  key={x.id}
                  className={`flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between ${focus === x.id ? 'rounded-md bg-amber-50 px-2 dark:bg-amber-950/20' : ''}`}
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        className="font-medium hover:underline"
                        href={`/hr/attendance?tab=workers&edit=${x.worker_id}`}
                      >
                        {person.get(x.worker_id) ?? 'osoba usunięta'}
                      </Link>
                      <Select value={x.kind} onValueChange={k => setDocKind(x.id, k)}>
                        <SelectTrigger className="h-7 w-auto gap-1 border-dashed px-2 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {Object.entries(KIND_LABELS).map(([k, l]) => (
                            <SelectItem key={k} value={k}>
                              {l}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {x.kind === 'contract' && x.signed && (
                        <Badge variant="outline" className="text-green-700 dark:text-green-400">
                          podpisana
                        </Badge>
                      )}
                      {isExtraKind(x.kind) && (x.valid_until || x.replaced_by) && (
                        <Badge variant="outline">{expiryText(expiryStatus(x, todayIso()), x.valid_until)}</Badge>
                      )}
                      {x.important && x.handled_at && <Badge variant="secondary">załatwione {d(x.handled_at)}</Badge>}
                      {x.ai_deadline && (x.kind === 'contract' || x.kind === 'annex') ? (
                        <Badge variant="outline" className={x.ai_deadline < todayIso() ? 'text-muted-foreground' : ''}>
                          {x.ai_deadline < todayIso() ? 'umowa wygasła' : 'umowa do'} {d(x.ai_deadline)}
                        </Badge>
                      ) : (
                        x.ai_deadline && !x.handled_at && <Badge variant="outline">termin {d(x.ai_deadline)}</Badge>
                      )}
                    </div>
                    <button
                      className="flex max-w-full items-center gap-1.5 text-left text-sm text-muted-foreground hover:underline"
                      onClick={() => show(x.id)}
                    >
                      <FileText className="h-4 w-4 shrink-0 text-blue-600" />
                      <span className="truncate">{x.name}</span>
                      <span className="shrink-0">· {d(x.created_at)}</span>
                    </button>
                    {x.ai_summary && <p className="text-sm">{x.ai_summary}</p>}
                    {x.handled_at || !x.important ? null : <Actions x={x} />}
                  </div>
                  {x.important && x.handled_at && (
                    <Button size="sm" variant="ghost" onClick={() => setHandled(x.id, false)}>
                      <RotateCcw className="mr-1 h-4 w-4" /> Przywróć
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {bulk && companyId && (
        <DocumentsBulkUpload
          companyId={companyId}
          workers={workers}
          onClose={() => setBulk(false)}
          onSaved={() => load()}
        />
      )}
    </div>
  )
}
