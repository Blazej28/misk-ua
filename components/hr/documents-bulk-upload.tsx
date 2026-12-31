'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, BellRing, CalendarClock, CheckCircle2, FileText, Loader2, Upload, X } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/http/client'
import { browserSupabase } from '@/lib/supabase/lazy-client'
import type { Worker } from '@/lib/hr/attendance/types'
import type { HrContractReading } from '@/lib/hr/contracts/ai'
import type { MatchResult } from '@/lib/hr/contracts/sign'
import { KIND_LABELS } from '@/lib/hr/documents/kinds'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { SearchableSelect } from '@/components/ui/searchable-select'

const ACCEPT = '.pdf,image/jpeg,image/png,image/webp'
const MAX = 20 * 1024 * 1024
const PARALLEL = 3

interface Row {
  key: string
  file: File
  state: 'uploading' | 'reading' | 'ready' | 'error' | 'saving' | 'saved'
  error?: string
  path?: string
  reading?: HrContractReading
  match?: MatchResult
  workerId: string
  include: boolean
  kind: string
  signed: boolean
  fields: {
    contract_number: string
    contract_date: string
    contract_start: string
    contract_end: string
    hourly_rate: string
  }
  savedNote?: string
}

const EMPTY_FIELDS = { contract_number: '', contract_date: '', contract_start: '', contract_end: '', hourly_rate: '' }

const d = (iso: string | null | undefined) => (iso ? iso.split('-').reverse().join('.') : '')

/**
 * Masowe wgranie dokumentów kadrowych: wiele plików naraz, AI rozpoznaje rodzaj dokumentu, osobę, daty
 * i co trzeba zrobić; plik trafia do kartoteki właściwej osoby. Pewne dopasowania (PESEL, numer umowy,
 * imię i nazwisko) są zaznaczone od razu, niepewne czekają na potwierdzenie.
 * mode 'contracts' (strona Umowy) zakłada, że to umowy; 'documents' przyjmuje dowolne pisma.
 */
export function DocumentsBulkUpload({
  mode = 'documents',
  companyId,
  workers,
  onClose,
  onSaved,
}: {
  mode?: 'contracts' | 'documents'
  companyId: string
  workers: Worker[]
  onClose: () => void
  onSaved: () => void
}) {
  const [rows, setRows] = useState<Row[]>([])
  const [saving, setSaving] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const rowsRef = useRef<Row[]>([])
  rowsRef.current = rows

  const sorted = useMemo(
    () =>
      [...workers].sort(
        (a, b) => a.last_name.localeCompare(b.last_name, 'pl') || a.first_name.localeCompare(b.first_name, 'pl'),
      ),
    [workers],
  )
  const name = (id: string) => {
    const w = workers.find(x => x.id === id)
    return w ? `${w.last_name} ${w.first_name}` : ''
  }

  const patch = (key: string, p: Partial<Row>) => setRows(rs => rs.map(r => (r.key === key ? { ...r, ...p } : r)))

  const processOne = async (row: Row) => {
    try {
      const prep = await api<{ path: string; token: string }>('/api/hr/attendance/documents/bulk', {
        method: 'POST',
        body: JSON.stringify({
          company_id: companyId,
          action: 'prepare',
          file_name: row.file.name,
          size: row.file.size,
        }),
      })
      const { error } = await (
        await browserSupabase()
      ).storage
        .from('invoice-attachments')
        .uploadToSignedUrl(prep.path, prep.token, row.file, {
          contentType: row.file.type || 'application/octet-stream',
        })
      if (error) throw new Error(`Nie udało się wysłać pliku: ${error.message}`)
      patch(row.key, { state: 'reading', path: prep.path })
      const { reading, match } = await api<{ reading: HrContractReading; match: MatchResult }>(
        '/api/hr/attendance/documents/bulk',
        {
          method: 'POST',
          body: JSON.stringify({
            company_id: companyId,
            action: 'read',
            path: prep.path,
            mime_type: row.file.type,
            file_name: row.file.name,
          }),
        },
      )
      patch(row.key, {
        state: 'ready',
        reading,
        match,
        workerId: match.worker_id ?? '',
        kind: mode === 'contracts' && reading.doc_kind === 'other' ? 'contract' : reading.doc_kind,
        include: !!match.worker_id && match.sure && (mode === 'documents' || reading.is_contract),
        signed: reading.signed_by_both,
        fields: {
          contract_number: reading.contract_number ?? '',
          contract_date: reading.contract_date ?? '',
          contract_start: reading.contract_start ?? '',
          contract_end: reading.contract_end ?? '',
          hourly_rate: reading.hourly_rate ? String(reading.hourly_rate) : '',
        },
      })
    } catch (e) {
      patch(row.key, { state: 'error', error: (e as Error).message })
    }
  }

  const add = async (list: FileList | null) => {
    const files = [...(list ?? [])]
    if (input.current) input.current.value = ''
    const fresh: Row[] = []
    for (const file of files) {
      if (file.size > MAX) {
        toast.error(`${file.name}: plik może mieć najwyżej 20 MB`)
        continue
      }
      fresh.push({
        key: crypto.randomUUID(),
        file,
        state: 'uploading',
        workerId: '',
        include: false,
        kind: mode === 'contracts' ? 'contract' : 'other',
        signed: false,
        fields: { ...EMPTY_FIELDS },
      })
    }
    if (!fresh.length) return
    setRows(rs => [...rs, ...fresh])
    const queue = [...fresh]
    await Promise.all(
      Array.from({ length: Math.min(PARALLEL, queue.length) }, async () => {
        for (let r = queue.shift(); r; r = queue.shift()) await processOne(r)
      }),
    )
  }

  // ten sam pracownik w kilku plikach = do sprawdzenia
  const dupes = useMemo(() => {
    const seen = new Map<string, number>()
    for (const r of rows)
      if (r.include && r.workerId && r.kind === 'contract' && r.state !== 'saved')
        seen.set(r.workerId, (seen.get(r.workerId) ?? 0) + 1)
    return new Set([...seen].filter(([, n]) => n > 1).map(([id]) => id))
  }, [rows])

  const busy = rows.some(r => r.state === 'uploading' || r.state === 'reading')
  const toSave = rows.filter(r => r.include && r.workerId && r.state === 'ready')

  const save = async () => {
    setSaving(true)
    let ok = 0
    for (const r of toSave) {
      patch(r.key, { state: 'saving' })
      try {
        const res = await api<{ updated: string[]; older: boolean; notified?: boolean }>(
          '/api/hr/attendance/documents/bulk',
          {
            method: 'POST',
            body: JSON.stringify({
              company_id: companyId,
              action: 'confirm',
              path: r.path,
              file_name: r.file.name,
              mime_type: r.file.type,
              size: r.file.size,
              worker_id: r.workerId,
              kind: r.kind,
              signed: r.signed,
              fields: r.fields,
              analysis: r.reading
                ? {
                    summary: r.reading.summary,
                    actions: r.reading.actions,
                    deadline: r.reading.deadline,
                    important: r.reading.important,
                  }
                : undefined,
            }),
          },
        )
        ok++
        patch(r.key, {
          state: 'saved',
          savedNote: res.notified
            ? 'księgowa dostała powiadomienie'
            : res.older
              ? 'starsza umowa: uzupełniono tylko puste pola'
              : res.updated.length
                ? 'uzupełniono dane umowy'
                : 'dodano plik',
        })
      } catch (e) {
        patch(r.key, { state: 'ready', error: (e as Error).message })
      }
    }
    setSaving(false)
    if (ok) {
      toast.success(
        mode === 'contracts'
          ? `Zapisano ${ok} ${ok === 1 ? 'umowę' : ok < 5 ? 'umowy' : 'umów'}`
          : `Zapisano ${ok} ${ok === 1 ? 'dokument' : ok < 5 ? 'dokumenty' : 'dokumentów'}`,
      )
      onSaved()
    }
  }

  // pliki, których nie zapisano, znikają ze skrzynki po zamknięciu okna
  const close = () => {
    for (const r of rowsRef.current) {
      if (r.path && r.state !== 'saved' && r.state !== 'saving') {
        api('/api/hr/attendance/documents/bulk', {
          method: 'POST',
          body: JSON.stringify({ company_id: companyId, action: 'discard', path: r.path }),
        }).catch(() => {})
      }
    }
    onClose()
  }
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (rowsRef.current.some(r => r.state !== 'saved')) e.preventDefault()
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [])

  const setField = (key: string, k: keyof Row['fields']) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setRows(rs => rs.map(r => (r.key === key ? { ...r, fields: { ...r.fields, [k]: e.target.value } } : r)))

  return (
    <Dialog open onOpenChange={o => !o && !saving && close()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>{mode === 'contracts' ? 'Wgraj wiele umów' : 'Dodaj dokumenty pracowników'}</DialogTitle>
          <DialogDescription>
            {mode === 'contracts'
              ? 'Wybierz pliki umów (PDF albo zdjęcia). Program odczyta, kogo dotyczy każda umowa, numer i daty, i doda ją do kartoteki tej osoby. Niepodpisane umowy dostaną stan „do podpisu” i przypomnienia, dopóki nie wgrasz skanu podpisanej.'
              : 'Wybierz pliki (PDF albo zdjęcia): umowy, zajęcia komornicze, L4, wypowiedzenia, świadectwa, PIT-2 i inne. Program rozpozna rodzaj dokumentu i pracownika, podpowie, co zrobić i do kiedy, a o ważnych pismach powiadomi księgową.'}
          </DialogDescription>
        </DialogHeader>

        <input
          ref={input}
          type="file"
          multiple
          accept={ACCEPT}
          className="hidden"
          onChange={e => add(e.target.files)}
        />
        <button
          type="button"
          onClick={() => input.current?.click()}
          onDragOver={e => e.preventDefault()}
          onDrop={e => {
            e.preventDefault()
            add(e.dataTransfer.files)
          }}
          className="flex w-full flex-col items-center gap-2 rounded-lg border-2 border-dashed p-6 text-sm text-muted-foreground hover:bg-muted/40"
        >
          <Upload className="h-6 w-6" />
          <span>
            <span className="font-medium text-foreground">Kliknij, aby wybrać pliki</span> albo przeciągnij je tutaj (do
            20 MB każdy)
          </span>
        </button>

        {rows.length > 0 && (
          <div className="space-y-2">
            {rows.map(r => {
              const ready = r.state === 'ready' || r.state === 'saving'
              const unsure =
                ready &&
                (!r.match?.sure ||
                  !r.workerId ||
                  (mode === 'contracts' && r.reading?.is_contract === false) ||
                  (r.kind === 'contract' && dupes.has(r.workerId)))
              return (
                <div
                  key={r.key}
                  className={`space-y-2 rounded-lg border p-3 text-sm ${r.state === 'saved' ? 'border-green-300 bg-green-50 dark:border-green-900 dark:bg-green-950/30' : unsure ? 'border-amber-300 bg-amber-50/60 dark:border-amber-900 dark:bg-amber-950/20' : ''}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      {ready && (
                        <Checkbox
                          checked={r.include}
                          disabled={!r.workerId || r.state === 'saving'}
                          onCheckedChange={v => patch(r.key, { include: v === true })}
                          aria-label="Zapisz ten plik"
                        />
                      )}
                      <FileText className="h-4 w-4 shrink-0 text-blue-600" />
                      <span className="truncate font-medium">{r.file.name}</span>
                    </div>
                    <div className="flex items-center gap-2 text-xs">
                      {r.state === 'uploading' && (
                        <span className="flex items-center gap-1 text-muted-foreground">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" /> wysyłanie
                        </span>
                      )}
                      {r.state === 'reading' && (
                        <span className="flex items-center gap-1 text-muted-foreground">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" /> czytam dokument
                        </span>
                      )}
                      {r.state === 'saving' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      {r.state === 'saved' && (
                        <span className="flex items-center gap-1 text-green-700 dark:text-green-400">
                          <CheckCircle2 className="h-3.5 w-3.5" /> zapisano u: {name(r.workerId)} ({r.savedNote})
                        </span>
                      )}
                      {r.state === 'error' && <span className="text-red-600">{r.error}</span>}
                      {ready && !unsure && r.match && <Badge variant="secondary">dopasowano: {r.match.reason}</Badge>}
                      {ready && unsure && (
                        <Badge variant="outline" className="border-amber-400 text-amber-700 dark:text-amber-400">
                          <AlertTriangle className="mr-1 h-3 w-3" />
                          {dupes.has(r.workerId) && r.kind === 'contract'
                            ? 'ta sama osoba w kilku umowach'
                            : mode === 'contracts' && r.reading?.is_contract === false
                              ? 'to chyba nie umowa'
                              : `sprawdź: ${r.match?.reason}`}
                        </Badge>
                      )}
                      {(r.state === 'ready' || r.state === 'error') && (
                        <button
                          type="button"
                          aria-label="Pomiń plik"
                          className="text-muted-foreground hover:text-foreground"
                          onClick={() => {
                            if (r.path)
                              api('/api/hr/attendance/documents/bulk', {
                                method: 'POST',
                                body: JSON.stringify({ company_id: companyId, action: 'discard', path: r.path }),
                              }).catch(() => {})
                            setRows(rs => rs.filter(x => x.key !== r.key))
                          }}
                        >
                          <X className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  {ready && (
                    <>
                      {(r.reading?.first_name || r.reading?.last_name || r.reading?.note) && (
                        <p className="text-xs text-muted-foreground">
                          {r.reading?.first_name || r.reading?.last_name
                            ? `W umowie: ${[r.reading.first_name, r.reading.last_name].filter(Boolean).join(' ')}`
                            : ''}
                          {r.reading?.pesel ? `, PESEL ${r.reading.pesel}` : ''}
                          {r.reading?.note ? ` · ${r.reading.note}` : ''}
                        </p>
                      )}
                      <div
                        className={`grid gap-2 ${r.kind === 'contract' ? 'sm:grid-cols-[1.4fr_1.2fr_1fr_1fr_1fr_1fr_0.7fr]' : 'sm:grid-cols-2'}`}
                      >
                        <SearchableSelect
                          aria-label="Osoba"
                          value={r.workerId}
                          onChange={v =>
                            patch(r.key, {
                              workerId: v,
                              include: true,
                              match: r.match ? { ...r.match, sure: true, reason: 'wybrano ręcznie' } : r.match,
                            })
                          }
                          placeholder="Wybierz osobę"
                          searchPlaceholder="Szukaj po imieniu lub nazwisku…"
                          emptyText="Brak osoby o takim nazwisku"
                          className={`h-8 ${r.workerId ? '' : 'text-muted-foreground'}`}
                          options={sorted.map(w => ({
                            value: w.id,
                            label: `${w.last_name} ${w.first_name}${!w.active ? ' (nieaktywna)' : ''}`,
                          }))}
                        />
                        <Select value={r.kind} onValueChange={v => patch(r.key, { kind: v })}>
                          <SelectTrigger className="h-8">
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
                        {r.kind === 'contract' && (
                          <>
                            <Input
                              className="h-8"
                              placeholder="Nr umowy"
                              value={r.fields.contract_number}
                              onChange={setField(r.key, 'contract_number')}
                            />
                            <Input
                              className="h-8"
                              type="date"
                              title="Data zawarcia"
                              value={r.fields.contract_date}
                              onChange={setField(r.key, 'contract_date')}
                            />
                            <Input
                              className="h-8"
                              type="date"
                              title="Obowiązuje od"
                              value={r.fields.contract_start}
                              onChange={setField(r.key, 'contract_start')}
                            />
                            <Input
                              className="h-8"
                              type="date"
                              title="Obowiązuje do"
                              value={r.fields.contract_end}
                              onChange={setField(r.key, 'contract_end')}
                            />
                            <Input
                              className="h-8"
                              inputMode="decimal"
                              placeholder="грн/год"
                              title="Stawka za godzinę"
                              value={r.fields.hourly_rate}
                              onChange={setField(r.key, 'hourly_rate')}
                            />
                          </>
                        )}
                      </div>
                      {r.kind === 'contract' ? (
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                          <span>Nr · zawarta · od · do · stawka (puste pola nie zmieniają kartoteki)</span>
                          <label className="flex cursor-pointer items-center gap-2 text-foreground">
                            <Checkbox checked={r.signed} onCheckedChange={v => patch(r.key, { signed: v === true })} />
                            Skan już podpisanej umowy (pracownik i właściciel)
                          </label>
                        </div>
                      ) : (
                        r.reading &&
                        (r.reading.summary || r.reading.actions.length > 0) && (
                          <div className="space-y-1 rounded-md bg-muted/50 p-2 text-xs">
                            {r.reading.summary && <p>{r.reading.summary}</p>}
                            {r.reading.actions.length > 0 && (
                              <ul className="list-disc space-y-0.5 pl-4">
                                {r.reading.actions.map((a, i) => (
                                  <li key={i}>{a}</li>
                                ))}
                              </ul>
                            )}
                            <div className="flex flex-wrap gap-3 pt-1 text-muted-foreground">
                              {r.reading.deadline && (
                                <span className="flex items-center gap-1 font-medium text-foreground">
                                  <CalendarClock className="h-3.5 w-3.5" /> termin {d(r.reading.deadline)}
                                </span>
                              )}
                              {r.reading.important && (
                                <span className="flex items-center gap-1">
                                  <BellRing className="h-3.5 w-3.5" /> po zapisaniu powiadomimy księgową
                                </span>
                              )}
                            </div>
                          </div>
                        )
                      )}
                    </>
                  )}
                </div>
              )
            })}
          </div>
        )}

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={close} disabled={saving}>
            {rows.some(r => r.state === 'saved') ? 'Zamknij' : 'Anuluj'}
          </Button>
          <Button onClick={save} disabled={saving || busy || !toSave.length}>
            {(saving || busy) && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {busy
              ? 'Czytam pliki…'
              : `Zapisz${toSave.length ? ` ${toSave.length}` : ''} ${toSave.length === 1 ? 'plik' : toSave.length > 1 && toSave.length < 5 ? 'pliki' : 'plików'}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
