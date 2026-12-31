'use client'

import { APP_TIME_ZONE } from '@/lib/country'
import { useMemo, useRef, useState } from 'react'
import {
  Award,
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { api } from '@/lib/http/client'
import { uploadWorkerFile, type WorkerFileRow } from '@/components/hr/worker-documents'
import {
  EXTRA_GROUPS,
  KIND_LABELS,
  NO_EXPIRY_KINDS,
  TYPICAL_YEARS,
  WORKER_DATE_FIELD,
  docDisplayName,
  expiryStatus,
  expiryText,
  type ExpiryStatus,
} from '@/lib/hr/documents/kinds'
import { DT } from '@/lib/hr/documents/docs-texts'

export type WorkerDateField = 'medical_exam_valid_until' | 'stay_valid_until' | 'work_valid_until'

const todayPl = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: APP_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
const plDate = (d: string) => d.split('-').reverse().join('.')

/** Data + n lat minus jeden dzień (typowy zapis „ważne do”). */
function plusYears(from: string, years: number) {
  const d = new Date(from + 'T12:00:00Z')
  d.setUTCFullYear(d.getUTCFullYear() + years)
  d.setUTCDate(d.getUTCDate() - 1)
  return d.toISOString().slice(0, 10)
}

const SYNC_LABEL: Record<string, string> = {
  medical: '„Orzeczenie ważne do” w badaniach lekarskich',
  residence_card: '„Pobyt ważny do” w legalizacji pobytu',
  work_permit: '„Praca ważna do” w legalizacji pobytu',
}

const BADGE: Record<ExpiryStatus, string> = {
  expired: 'border-red-400 text-red-700 dark:text-red-400',
  expiring: 'border-amber-400 text-amber-700 dark:text-amber-400',
  ok: 'border-emerald-400 text-emerald-700 dark:text-emerald-400',
  none: 'text-muted-foreground',
  replaced: 'text-muted-foreground',
}

interface FormState {
  mode: 'add' | 'edit' | 'renew'
  id?: string
  replaces?: string
  kind: string
  title: string
  doc_number: string
  issued_on: string
  valid_until: string
  notes: string
  file: File | null
}

const EMPTY: FormState = {
  mode: 'add',
  kind: 'auto',
  title: '',
  doc_number: '',
  issued_on: '',
  valid_until: '',
  notes: '',
  file: null,
}

/**
 * Kartoteka → „Dokumenty dodatkowe”: badania (medycyna pracy, wysokościowe, psychotechniczne, sanepid),
 * kwalifikacje (uprawnienia, certyfikaty, szkolenia, dyplomy) i dokumenty pobytowe (karta pobytu, zezwolenie, paszport).
 * Każdy ma numer, datę wydania, „ważny do”, uwagi i status; program przypomina 30, 14 i 7 dni przed wygaśnięciem.
 * Dane odczytane przez AI (OCR) czekają na zatwierdzenie (przycisk z ptaszkiem).
 * „Odnów” dodaje nowy dokument, a poprzedni zostaje w historii.
 */
export function ExtraDocuments({
  workerId,
  files,
  loading,
  onChanged,
  onSaved,
  onOpen,
  onRemove,
}: {
  workerId: string
  files: WorkerFileRow[]
  loading: boolean
  onChanged: () => Promise<void> | void
  onSaved: (f: { kind: string; valid_until?: string | null; synced?: WorkerDateField | null }) => void
  onOpen: (id: string) => void
  onRemove: (id: string) => Promise<void> | void
}) {
  const [form, setForm] = useState<FormState | null>(null)
  const [busy, setBusy] = useState(false)
  const [history, setHistory] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const today = todayPl()

  const current = useMemo(() => files.filter(f => !f.replaced_by), [files])
  const old = useMemo(() => files.filter(f => f.replaced_by), [files])
  const expired = current.filter(f => expiryStatus(f, today).status === 'expired').length
  const expiring = current.filter(f => expiryStatus(f, today).status === 'expiring').length

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setForm(f => (f ? { ...f, [k]: v } : f))

  const startEdit = (f: WorkerFileRow) =>
    setForm({
      mode: 'edit',
      id: f.id,
      kind: f.kind,
      title: f.title ?? '',
      doc_number: f.doc_number ?? '',
      issued_on: f.issued_on ?? '',
      valid_until: f.valid_until ?? '',
      notes: f.notes ?? '',
      file: null,
    })
  const startRenew = (f: WorkerFileRow) =>
    setForm({
      mode: 'renew',
      replaces: f.id,
      kind: f.kind,
      title: f.title ?? '',
      doc_number: '',
      issued_on: today,
      valid_until: TYPICAL_YEARS[f.kind] ? plusYears(today, TYPICAL_YEARS[f.kind]) : '',
      notes: f.notes ?? '',
      file: null,
    })

  const approve = async (f: WorkerFileRow) => {
    try {
      const r = await api<{ file: WorkerFileRow; synced?: WorkerDateField | null }>('/api/hr/attendance/documents', {
        method: 'PATCH',
        body: JSON.stringify({ id: f.id, review: 'approve' }),
      })
      onSaved({ ...r.file, synced: r.synced })
      toast.success(DT.review.approved)
      await onChanged()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const save = async () => {
    if (!form) return
    if (form.mode !== 'edit' && !form.file) return toast.error('Wybierz plik: skan albo zdjęcie dokumentu')
    if (form.valid_until && form.issued_on && form.valid_until < form.issued_on)
      return toast.error('„Ważny do” nie może być przed datą wydania')
    setBusy(true)
    try {
      const fields = {
        title: form.title || null,
        doc_number: form.doc_number || null,
        issued_on: form.issued_on || null,
        valid_until: form.valid_until || null,
        notes: form.notes || null,
      }
      if (form.mode === 'edit') {
        const r = await api<{ file: WorkerFileRow; synced?: WorkerDateField | null }>('/api/hr/attendance/documents', {
          method: 'PATCH',
          // zapis poprawionych danych dokumentu „do zatwierdzenia” = zatwierdzenie odczytu AI
          body: JSON.stringify({
            id: form.id,
            kind: form.kind,
            ...fields,
            ...(files.find(x => x.id === form.id)?.review_status === 'pending' ? { review: 'approve' } : {}),
          }),
        })
        onSaved({ ...r.file, synced: r.synced })
        toast.success('Zapisano zmiany')
      } else {
        // „Rozpoznaj z pliku”: puste pola uzupełni odczyt AI, wpisane zostają
        const auto = form.kind === 'auto'
        const typed = Object.fromEntries(Object.entries(fields).filter(([, v]) => v)) as typeof fields
        const saved = await uploadWorkerFile(workerId, form.file!, form.kind, undefined, {
          ...(auto ? typed : fields),
          replaces: form.replaces ?? null,
        })
        onSaved(saved)
        const sync = saved.synced && SYNC_LABEL[saved.kind] ? ` Zaktualizowano ${SYNC_LABEL[saved.kind]}.` : ''
        toast.success(
          `${form.mode === 'renew' ? 'Odnowiono' : 'Dodano'}: ${docDisplayName(saved)}${saved.valid_until ? `, ważny do ${plDate(saved.valid_until)}` : ''}.${sync}`,
        )
      }
      setForm(null)
      await onChanged()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const row = (f: WorkerFileRow, faded = false) => {
    const st = expiryStatus(f, today)
    return (
      <div key={f.id} className={`flex items-start justify-between gap-2 py-2 ${faded ? 'opacity-60' : ''}`}>
        <button className="min-w-0 text-left" onClick={() => onOpen(f.id)}>
          <div className="truncate font-medium hover:underline">{docDisplayName(f)}</div>
          <div className="text-xs text-muted-foreground">
            {[
              f.title ? KIND_LABELS[f.kind] : null,
              f.doc_number && `nr ${f.doc_number}`,
              f.issued_on && `wydany ${plDate(f.issued_on)}`,
            ]
              .filter(Boolean)
              .join(' · ')}
          </div>
          {f.notes && <div className="text-xs italic text-muted-foreground">{f.notes}</div>}
        </button>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">
          {f.review_status === 'pending' && (
            <Badge variant="outline" className="border-sky-400 text-sky-700 dark:text-sky-400">
              {DT.review.pendingBadge}
            </Badge>
          )}
          {f.review_status === 'rejected' && (
            <Badge variant="outline" className="text-muted-foreground line-through">
              {DT.review.reject}
            </Badge>
          )}
          <Badge variant="outline" className={BADGE[st.status]}>
            {expiryText(st, f.valid_until)}
          </Badge>
          {!faded && f.review_status === 'pending' && (
            <Button
              size="icon"
              variant="ghost"
              className="h-7 w-7"
              aria-label={DT.review.approve}
              title={DT.review.approve}
              onClick={() => approve(f)}
            >
              <Check className="h-4 w-4" />
            </Button>
          )}
          {!faded && (
            <>
              <Button
                size="icon"
                variant="ghost"
                className="h-7 w-7"
                aria-label="Odnów"
                title="Odnów: dodaj nowy dokument w miejsce tego"
                onClick={() => startRenew(f)}
              >
                <RefreshCw className="h-4 w-4" />
              </Button>
              <Button size="icon" variant="ghost" className="h-7 w-7" aria-label="Edytuj" onClick={() => startEdit(f)}>
                <Pencil className="h-4 w-4" />
              </Button>
            </>
          )}
          <Button size="icon" variant="ghost" className="h-7 w-7" aria-label="Pobierz" onClick={() => onOpen(f.id)}>
            <Download className="h-4 w-4" />
          </Button>
          <Button size="icon" variant="ghost" className="h-7 w-7" aria-label="Usuń" onClick={() => onRemove(f.id)}>
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      </div>
    )
  }

  const kind = form?.kind ?? 'auto'
  const quickFrom = form?.issued_on || today

  return (
    <div className="space-y-2 rounded-lg border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 font-medium">
          <Award className="h-4 w-4" /> Dokumenty dodatkowe
          {expired > 0 && (
            <Badge variant="outline" className={BADGE.expired}>
              wygasłe: {expired}
            </Badge>
          )}
          {expiring > 0 && (
            <Badge variant="outline" className={BADGE.expiring}>
              kończą się: {expiring}
            </Badge>
          )}
        </div>
        {!form && (
          <Button size="sm" variant="outline" onClick={() => setForm({ ...EMPTY })}>
            <Plus className="mr-1 h-4 w-4" /> Dodaj dokument
          </Button>
        )}
      </div>

      {form && (
        <div className="space-y-3 rounded-md bg-muted/40 p-3">
          <div className="flex items-center justify-between">
            <div className="text-sm font-medium">
              {form.mode === 'edit'
                ? 'Edycja dokumentu'
                : form.mode === 'renew'
                  ? 'Odnowienie dokumentu'
                  : 'Nowy dokument'}
            </div>
            <Button size="icon" variant="ghost" className="h-7 w-7" aria-label="Zamknij" onClick={() => setForm(null)}>
              <X className="h-4 w-4" />
            </Button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>Rodzaj</Label>
              <Select value={kind} onValueChange={v => set('kind', v)}>
                <SelectTrigger aria-label="Rodzaj">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {form.mode !== 'edit' && <SelectItem value="auto">Rozpoznaj z pliku</SelectItem>}
                  {EXTRA_GROUPS.map(g => (
                    <SelectGroup key={g.label}>
                      <SelectLabel>{g.label}</SelectLabel>
                      {g.kinds.map(k => (
                        <SelectItem key={k} value={k}>
                          {KIND_LABELS[k]}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>Nazwa (opcjonalnie)</Label>
              <Input
                aria-label="Nazwa (opcjonalnie)"
                value={form.title}
                placeholder="np. Uprawnienia SEP E do 1 kV"
                onChange={e => set('title', e.target.value)}
                maxLength={160}
              />
            </div>
            <div className="space-y-1">
              <Label>Numer dokumentu</Label>
              <Input
                aria-label="Numer dokumentu"
                value={form.doc_number}
                onChange={e => set('doc_number', e.target.value)}
                maxLength={80}
              />
            </div>
            <div className="space-y-1">
              <Label>Data wydania</Label>
              <Input
                aria-label="Data wydania"
                type="date"
                value={form.issued_on}
                onChange={e => set('issued_on', e.target.value)}
              />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <Label>Ważny do</Label>
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  aria-label="Ważny do"
                  type="date"
                  className="w-44"
                  value={form.valid_until}
                  onChange={e => set('valid_until', e.target.value)}
                />
                {[1, 2, 3, 5].map(y => (
                  <Button
                    key={y}
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8"
                    onClick={() => set('valid_until', plusYears(quickFrom, y))}
                  >
                    +{y} {y === 1 ? 'rok' : y < 5 ? 'lata' : 'lat'}
                  </Button>
                ))}
                <Button type="button" size="sm" variant="ghost" className="h-8" onClick={() => set('valid_until', '')}>
                  Bezterminowo
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                {kind === 'auto'
                  ? 'Puste pola uzupełnię z pliku (rodzaj, numer, daty). Wpisane przez Ciebie zostają, a odczytane trzeba zatwierdzić.'
                  : NO_EXPIRY_KINDS.includes(kind)
                    ? 'Dyplomy zwykle są bezterminowe.'
                    : 'Przypomnienie w aplikacji i e-mailem przyjdzie 30, 14 i 7 dni przed końcem ważności.'}
                {SYNC_LABEL[kind] && WORKER_DATE_FIELD[kind]
                  ? ` Nowsza data trafi też do pola ${SYNC_LABEL[kind]}.`
                  : ''}
              </p>
            </div>
            <div className="space-y-1 sm:col-span-2">
              <Label>{DT.form.notes}</Label>
              <Input
                aria-label={DT.form.notes}
                value={form.notes}
                placeholder={DT.form.notesPlaceholder}
                onChange={e => set('notes', e.target.value)}
                maxLength={500}
              />
              <p className="text-xs text-muted-foreground">{DT.page.privacy}</p>
            </div>
            {form.mode !== 'edit' && (
              <div className="space-y-1 sm:col-span-2">
                <Label>Plik (PDF albo zdjęcie)</Label>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    aria-label="Plik (PDF albo zdjęcie)"
                    ref={fileInput}
                    type="file"
                    accept="application/pdf,image/*"
                    className="hidden"
                    onChange={e => set('file', e.target.files?.[0] ?? null)}
                  />
                  <Button type="button" size="sm" variant="outline" onClick={() => fileInput.current?.click()}>
                    <Upload className="mr-1 h-4 w-4" /> {form.file ? 'Zmień plik' : 'Wybierz plik'}
                  </Button>
                  {form.file && <span className="truncate text-sm text-muted-foreground">{form.file.name}</span>}
                </div>
              </div>
            )}
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setForm(null)} disabled={busy}>
              Anuluj
            </Button>
            <Button size="sm" onClick={save} disabled={busy}>
              {busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
              {busy && kind === 'auto' ? 'Czytam plik…' : form.mode === 'renew' ? 'Odnów' : 'Zapisz'}
            </Button>
          </div>
        </div>
      )}

      {loading ? (
        <Loader2 className="h-4 w-4 animate-spin" />
      ) : current.length ? (
        EXTRA_GROUPS.map(g => {
          const list = current
            .filter(f => g.kinds.includes(f.kind))
            .sort((a, b) => (a.valid_until ?? '9999').localeCompare(b.valid_until ?? '9999'))
          if (!list.length) return null
          return (
            <div key={g.label}>
              <div className="pt-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">{g.label}</div>
              <div className="divide-y text-sm">{list.map(f => row(f))}</div>
            </div>
          )
        })
      ) : (
        !form && (
          <p className="text-sm text-muted-foreground">
            Brak dokumentów dodatkowych. Dodaj badania lekarskie, szkolenia BHP, uprawnienia, certyfikaty, dyplomy albo
            kartę pobytu.
          </p>
        )
      )}

      {old.length > 0 && (
        <div>
          <button
            className="flex items-center gap-1 text-xs text-muted-foreground hover:underline"
            onClick={() => setHistory(h => !h)}
          >
            {history ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />} Poprzednie wersje (
            {old.length})
          </button>
          {history && <div className="divide-y text-sm">{old.map(f => row(f, true))}</div>}
        </div>
      )}
    </div>
  )
}
