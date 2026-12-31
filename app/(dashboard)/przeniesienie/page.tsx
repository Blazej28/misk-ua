'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import {
  ArrowRight,
  Bomb,
  CheckCircle2,
  Circle,
  CircleSlash,
  FileText,
  Loader2,
  Mail,
  Sparkles,
  Upload,
  UserPlus,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Progress } from '@/components/ui/progress'
import { Textarea } from '@/components/ui/textarea'
import { CopyButton } from '@/components/ui/copy-button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { api } from '@/lib/http/client'
import { useApp } from '@/lib/context'
import { appendUploadFile } from '@/lib/storage/staged-upload'
import { NewClientDialog } from '@/components/przeniesienie/new-client-dialog'
import { OwnerInviteCard } from '@/components/przeniesienie/owner-invite-card'
import { cn } from '@/lib/utils'
import {
  GROUP_LABEL,
  GROUP_ORDER,
  ITEM_BY_KEY,
  STATUS_LABEL,
  WHO_LABEL,
  isDone,
  itemState,
  itemsFor,
  nextQuestions,
  progress,
  requestText,
  type ItemState,
  type MigrationItem,
  type MigrationProfile,
  type MigrationStatus,
  type MigrationWho,
} from '@/lib/przeniesienie/checklist'

interface SavedItem {
  item_key: string
  status: MigrationStatus
  who: MigrationWho | null
  note: string | null
}

interface MigrationFile {
  id: string
  document_id: string | null
  file_name: string
  file_size: number | null
  kind_label: string
  item_key: string | null
  action_text: string | null
  source: 'rules' | 'ai' | 'user'
  created_at: string
}

interface State {
  companyName: string | null
  profile: MigrationProfile
  hasEmployees: boolean
  items: SavedItem[]
  files: MigrationFile[]
}

const NONE = '__none'

export default function PanelBombaPage() {
  const { activeCompany, userCompanies, setActiveCompany, refreshCompanies, viewMode } = useApp()
  const companyId = activeCompany?.id
  const [newOpen, setNewOpen] = useState(false)
  // Nowo założony klient: po odświeżeniu listy firm przełączamy się na niego
  const [pendingId, setPendingId] = useState<string | null>(null)
  useEffect(() => {
    if (!pendingId) return
    const c = userCompanies.find(x => x.id === pendingId)
    if (c) {
      setActiveCompany(c)
      setPendingId(null)
    }
  }, [pendingId, userCompanies, setActiveCompany])
  const onCreated = async (id: string) => {
    setPendingId(id)
    await refreshCompanies()
  }
  const newClient = (
    <>
      <Button className="bg-orange-700 hover:bg-orange-800" onClick={() => setNewOpen(true)}>
        <UserPlus className="mr-2 h-4 w-4" /> Nowy klient od starego biura
      </Button>
      <NewClientDialog open={newOpen} onOpenChange={setNewOpen} onCreated={onCreated} />
    </>
  )
  const [data, setData] = useState<State | null>(null)
  const [missing, setMissing] = useState('')
  const [queue, setQueue] = useState<string[]>([])
  const [drag, setDrag] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const load = useCallback(() => {
    if (!companyId) return
    api<State>(`/api/przeniesienie?companyId=${companyId}`)
      .then(setData)
      .catch(e => {
        if ((e as Error & { data?: { missing?: boolean } }).data?.missing) setMissing((e as Error).message)
        else toast.error((e as Error).message)
      })
  }, [companyId])
  useEffect(load, [load])

  const items = useMemo(() => (data ? itemsFor(data.profile) : []), [data])
  const states = useMemo(() => {
    const out: Record<string, ItemState> = {}
    if (!data) return out
    const counts: Record<string, number> = {}
    for (const f of data.files) if (f.item_key) counts[f.item_key] = (counts[f.item_key] ?? 0) + 1
    for (const it of items)
      out[it.key] = itemState(
        it.key,
        data.items.find(s => s.item_key === it.key),
        counts[it.key] ?? 0,
      )
    return out
  }, [data, items])
  const prog = useMemo(() => progress(items, states), [items, states])
  const questions = useMemo(() => nextQuestions(items, states, 3), [items, states])
  const request = useMemo(() => requestText(items, states, data?.companyName), [items, states, data?.companyName])

  const saveItem = async (key: string, patch: { status?: MigrationStatus; who?: MigrationWho | null }) => {
    if (!companyId) return
    try {
      const r = await api<{ item: SavedItem }>('/api/przeniesienie', {
        method: 'PATCH',
        body: JSON.stringify({ company_id: companyId, item_key: key, ...patch }),
      })
      setData(d => (d ? { ...d, items: [...d.items.filter(i => i.item_key !== key), r.item] } : d))
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const setFileItem = async (fileId: string, key: string | null) => {
    if (!companyId) return
    try {
      const r = await api<{ file: MigrationFile }>('/api/przeniesienie', {
        method: 'PATCH',
        body: JSON.stringify({ company_id: companyId, file_id: fileId, item_key: key }),
      })
      setData(d => (d ? { ...d, files: d.files.map(f => (f.id === fileId ? r.file : f)) } : d))
      if (key) load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const removeFile = async (fileId: string) => {
    if (!companyId) return
    try {
      await api(`/api/przeniesienie?companyId=${companyId}&fileId=${fileId}`, { method: 'DELETE' })
      setData(d => (d ? { ...d, files: d.files.filter(f => f.id !== fileId) } : d))
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const upload = async (list: FileList | File[] | null) => {
    if (!companyId || !list) return
    const files = Array.from(list)
    if (!files.length) return
    setQueue(q => [...q, ...files.map(f => f.name)])
    let ok = 0
    // Po kolei: każdy plik osobno rozpoznany, błąd jednego nie zatrzymuje reszty
    for (const file of files) {
      try {
        const fd = new FormData()
        fd.append('companyId', companyId)
        await appendUploadFile(fd, companyId, file)
        const res = await fetch('/api/przeniesienie', { method: 'POST', body: fd })
        const json = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(json.error || `${file.name}: błąd ${res.status}`)
        ok++
        setData(d => (d ? { ...d, files: [json.file as MigrationFile, ...d.files] } : d))
      } catch (e) {
        toast.error((e as Error).message)
      } finally {
        setQueue(q => {
          const i = q.indexOf(file.name)
          return i < 0 ? q : [...q.slice(0, i), ...q.slice(i + 1)]
        })
      }
    }
    if (ok) {
      toast.success(ok === 1 ? 'Plik rozpoznany' : `Rozpoznano pliki: ${ok}`)
      load()
    }
  }

  if (!companyId)
    return (
      <div className="p-6">
        <Card>
          <CardContent className="space-y-4 py-10 text-center text-sm text-muted-foreground">
            <p>
              Załóż nowego klienta od starego biura (wystarczy kod firmy albo jego dokument) albo wybierz firmę w
              „Pracujesz w firmie”.
            </p>
            {newClient}
          </CardContent>
        </Card>
      </div>
    )

  return (
    <div className="flex-1 space-y-6 p-4 md:p-6">
      {/* Nagłówek z zachętą */}
      <div className="relative overflow-hidden rounded-2xl border bg-gradient-to-br from-orange-500/15 via-rose-500/10 to-violet-500/15 p-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="flex items-start gap-4">
            <div className="rounded-2xl bg-orange-700 p-3 text-white shadow-lg">
              <Bomb className="h-7 w-7" />
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight md:text-3xl">Panel Bomba</h1>
              <p className="text-base font-medium text-muted-foreground">przenoszenie danych ze starego biura</p>
              <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
                Wrzuć wszystko, co masz od poprzedniego biura i ze starych programów – do jednej skrytki. MiSKa rozpozna
                każdy plik, powie, co to jest i co z nim zrobić, a checklista dopilnuje, żeby niczego nie zabrakło.
              </p>
            </div>
          </div>
          <div className="flex flex-col gap-3">
            {viewMode === 'accountant' && newClient}
            {data && (
              <div className="min-w-[220px] rounded-xl bg-background/70 p-4">
                <div className="text-xs text-muted-foreground">{data.companyName ?? activeCompany?.name}</div>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="text-3xl font-bold">{prog.pct}%</span>
                  <span className="text-sm text-muted-foreground">
                    gotowe ({prog.done} z {prog.total})
                  </span>
                </div>
                <Progress aria-label={`Postęp przeniesienia: ${prog.pct}%`} value={prog.pct} className="mt-2 h-2.5" />
              </div>
            )}
          </div>
        </div>
      </div>

      {missing && (
        <Card className="border-amber-300 bg-amber-50 dark:bg-amber-950/30">
          <CardContent className="py-4 text-sm">{missing}</CardContent>
        </Card>
      )}

      {/* Skrytka na pliki */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => inputRef.current?.click()}
        onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && inputRef.current?.click()}
        onDragOver={e => {
          e.preventDefault()
          setDrag(true)
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={e => {
          e.preventDefault()
          setDrag(false)
          upload(e.dataTransfer.files)
        }}
        className={cn(
          'flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed p-8 text-center transition-colors',
          drag
            ? 'border-orange-500 bg-orange-500/10'
            : 'border-muted-foreground/30 hover:border-orange-400 hover:bg-muted/40',
        )}
      >
        <Upload className="h-8 w-8 text-orange-700 dark:text-orange-400" />
        <div className="text-base font-semibold">Skrytka: przeciągnij tu pliki albo kliknij</div>
        <div className="max-w-xl text-sm text-muted-foreground">
          Усе разом: звітність у XML із квитанціями, банківські виписки, Excel і CSV (оборотно-сальдова відомість, план
          рахунків, контрагенти, основні засоби, зарплата), PDF і фото договорів, полісів та довіреностей.
        </div>
        <input
          ref={inputRef}
          type="file"
          multiple
          className="hidden"
          onChange={e => {
            upload(e.target.files)
            e.target.value = ''
          }}
        />
      </div>

      {queue.length > 0 && (
        <Card>
          <CardContent className="space-y-1 py-4">
            {queue.map((n, i) => (
              <div key={`${n}-${i}`} className="flex items-center gap-2 text-sm">
                <Loader2 className="h-4 w-4 animate-spin text-orange-700 dark:text-orange-400" /> {n} – rozpoznaję…
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <div className="space-y-6">
          {/* Rozpoznane pliki */}
          {data && data.files.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Rozpoznane pliki ({data.files.length})</CardTitle>
                <CardDescription>
                  Co to jest i co z tym zrobić. Pliki są zapisane w Moich dokumentach klienta. Gdy MiSKa się pomyli,
                  wybierz właściwą pozycję w polu „Czego dotyczy”.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {data.files.map(f => {
                  const it = f.item_key ? ITEM_BY_KEY[f.item_key] : null
                  return (
                    <div key={f.id} className="rounded-xl border p-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 items-start gap-2">
                          <FileText className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                          <div className="min-w-0">
                            <div className="truncate text-sm font-medium">{f.file_name}</div>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5">
                              <Badge variant="secondary">Co to jest: {f.kind_label}</Badge>
                              {f.source === 'ai' && (
                                <Badge variant="outline" className="gap-1">
                                  <Sparkles className="h-3 w-3" /> rozpoznała MiSKa
                                </Badge>
                              )}
                              {!it && <Badge className="bg-amber-700 hover:bg-amber-700">wybierz, czego dotyczy</Badge>}
                            </div>
                          </div>
                        </div>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 shrink-0"
                          title="Usuń z listy (plik zostaje w Moich dokumentach)"
                          onClick={() => removeFile(f.id)}
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      </div>
                      <div className="mt-2 grid gap-2 md:grid-cols-[260px_1fr] md:items-center">
                        <Select
                          value={f.item_key ?? NONE}
                          onValueChange={v => setFileItem(f.id, v === NONE ? null : v)}
                        >
                          <SelectTrigger className="h-8 text-xs">
                            <SelectValue placeholder="Czego dotyczy" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value={NONE}>Czego dotyczy? (nie wiem)</SelectItem>
                            {items.map(i => (
                              <SelectItem key={i.key} value={i.key}>
                                {i.title}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                          <span>Co z tym zrobić: {f.action_text}</span>
                          {it && (
                            <Link href={it.href} className="inline-flex items-center gap-1 font-medium text-primary">
                              {it.hrefLabel} <ArrowRight className="h-3 w-3" />
                            </Link>
                          )}
                        </div>
                      </div>
                    </div>
                  )
                })}
              </CardContent>
            </Card>
          )}

          {/* Checklista */}
          {data && (
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Checklista przeniesienia</CardTitle>
                <CardDescription>
                  Dopasowana do formy firmy. Wrzucony plik sam odhacza pozycję; resztę oznacz: „mam”, „poproszone”
                  (poprosisz stare biuro) albo „nie dotyczy”.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-5">
                {GROUP_ORDER.map(g => {
                  const list = items.filter(i => i.group === g)
                  if (!list.length) return null
                  return (
                    <div key={g}>
                      <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        {GROUP_LABEL[g]}
                      </div>
                      <div className="space-y-2">
                        {list.map(it => (
                          <ChecklistRow
                            key={it.key}
                            item={it}
                            state={states[it.key]}
                            onStatus={s => saveItem(it.key, { status: s })}
                            onWho={w => saveItem(it.key, { who: w, ...(w ? { status: 'asked' } : {}) })}
                          />
                        ))}
                      </div>
                    </div>
                  )
                })}
              </CardContent>
            </Card>
          )}
        </div>

        <div className="space-y-6">
          {/* Klient w MiSK: zaproszenie właściciela i potwierdzenie osoby z linku */}
          <OwnerInviteCard key={companyId} companyId={companyId} />

          {/* MiSKa pyta */}
          {data && (
            <Card className="border-violet-300/60">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-lg">
                  <Sparkles className="h-5 w-5 text-violet-500" /> MiSKa pyta
                </CardTitle>
                <CardDescription>A co z tym jeszcze? Odpowiedz jednym kliknięciem.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {questions.length === 0 ? (
                  <p className="text-sm">
                    Wszystko sprawdzone.{' '}
                    {prog.pct === 100 ? 'Klient przeniesiony – bomba!' : 'Zostały tylko prośby do starego biura.'}
                  </p>
                ) : (
                  questions.map(q => (
                    <div key={q.key} className="rounded-xl bg-violet-500/10 p-3">
                      <p className="text-sm">{q.question}</p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {q.askWho ? (
                          <>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => saveItem(q.key, { who: 'old_office', status: 'asked' })}
                            >
                              Robi stara księgowa
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => saveItem(q.key, { who: 'us', status: 'asked' })}
                            >
                              Robimy my
                            </Button>
                          </>
                        ) : (
                          <>
                            <Button size="sm" variant="outline" onClick={() => inputRef.current?.click()}>
                              Mam – wrzucam plik
                            </Button>
                            <Button size="sm" variant="outline" onClick={() => saveItem(q.key, { status: 'have' })}>
                              Mam (bez pliku)
                            </Button>
                            <Button size="sm" variant="outline" onClick={() => saveItem(q.key, { status: 'asked' })}>
                              Poproszę stare biuro
                            </Button>
                          </>
                        )}
                        <Button size="sm" variant="ghost" onClick={() => saveItem(q.key, { status: 'na' })}>
                          Nie dotyczy
                        </Button>
                      </div>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          )}

          {/* Prośba do starego biura */}
          {request && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-lg">
                  <Mail className="h-5 w-5" /> Prośba do starego biura
                </CardTitle>
                <CardDescription>Gotowa treść z pozycji „poproszone” – skopiuj do maila.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                <Textarea readOnly value={request} rows={10} className="text-xs" />
                <CopyButton value={request} label="Kopiuj treść" />
              </CardContent>
            </Card>
          )}

          <Card>
            <CardContent className="space-y-2 py-4 text-sm text-muted-foreground">
              <p>
                Papierowe dokumenty od starego biura spisz w{' '}
                <Link href="/companies/protokoly-przekazania" className="font-medium text-primary">
                  Protokołach przekazania
                </Link>
                .
              </p>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}

function ChecklistRow({
  item,
  state,
  onStatus,
  onWho,
}: {
  item: MigrationItem
  state: ItemState | undefined
  onStatus: (s: MigrationStatus) => void
  onWho: (w: MigrationWho | null) => void
}) {
  const s = state ?? { status: 'todo' as MigrationStatus, who: null, note: null, files: 0 }
  const done = isDone(item, s)
  const Icon = s.status === 'na' ? CircleSlash : done ? CheckCircle2 : Circle
  return (
    <div className={cn('rounded-xl border p-3', done && 'bg-emerald-500/5')}>
      <div className="flex flex-col gap-2 md:flex-row md:items-start md:justify-between">
        <div className="flex items-start gap-2">
          <Icon
            className={cn(
              'mt-0.5 h-5 w-5 shrink-0',
              s.status === 'na'
                ? 'text-muted-foreground'
                : done
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : s.status === 'asked'
                    ? 'text-amber-700 dark:text-amber-400'
                    : 'text-muted-foreground/50',
            )}
          />
          <div>
            <div className="text-sm font-medium">{item.title}</div>
            <div className="text-xs text-muted-foreground">{item.hint}</div>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
              {s.files > 0 && <Badge variant="secondary">plików: {s.files}</Badge>}
              {s.who && <Badge variant="outline">{WHO_LABEL[s.who]}</Badge>}
              <Link href={item.href} className="inline-flex items-center gap-1 font-medium text-primary">
                {item.hrefLabel} <ArrowRight className="h-3 w-3" />
              </Link>
            </div>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap gap-1.5 md:justify-end">
          {item.askWho && (
            <Select value={s.who ?? NONE} onValueChange={v => onWho(v === NONE ? null : (v as MigrationWho))}>
              <SelectTrigger className="h-8 w-[170px] text-xs">
                <SelectValue placeholder="Kto robi?" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Kto robi?</SelectItem>
                <SelectItem value="old_office">{WHO_LABEL.old_office}</SelectItem>
                <SelectItem value="us">{WHO_LABEL.us}</SelectItem>
              </SelectContent>
            </Select>
          )}
          <Select value={s.status} onValueChange={v => onStatus(v as MigrationStatus)}>
            <SelectTrigger className="h-8 w-[150px] text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(Object.keys(STATUS_LABEL) as MigrationStatus[]).map(k => (
                <SelectItem key={k} value={k}>
                  {STATUS_LABEL[k]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
    </div>
  )
}
