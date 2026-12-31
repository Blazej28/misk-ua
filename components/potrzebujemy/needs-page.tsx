'use client'

import Link from 'next/link'
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { BanknoteIcon, CheckCircle2, FileWarning, Loader2, Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Progress } from '@/components/ui/progress'
import { ClientKsefQuestionsCard } from '@/components/client-dashboard/client-ksef-questions-card'
import { DUE_LABEL, left, pln, plDate, type DueRow } from '@/components/client-dashboard/client-dashboard-model'
import { BankStatementsCard } from '@/components/bank/bank-statements-card'
import { missingLine, type MissingItem } from '@/lib/braki/core'
import { monthLabelPl } from '@/lib/ksef/booking-month'
import { appendUploadFile } from '@/lib/storage/staged-upload'
import { NEEDS_ANCHOR, splitTaxDue, TAX_SOON_DAYS } from '@/lib/client/today'
import { needsProgress } from '@/lib/potrzebujemy/core'
import { todayInCountry } from '@/lib/today'

const thisMonth = () => todayInCountry().slice(0, 7)

/**
 * „Czego od Ciebie potrzebujemy”: jedna strona klienta z tym, o co prosi księgowa – brakujące dokumenty
 * (plik wgrywa się przy pozycji i od razu ją zamyka), pytania o faktury z KSeF i kwoty do zapłaty.
 * Łączy Listę braków, pytania KSeF i „Do zapłaty” z Panelu klienta; nic nie wysyła do urzędów.
 */
export function NeedsPage({ companyId, companyName }: { companyId: string; companyName: string }) {
  const [missing, setMissing] = useState<MissingItem[] | null>(null)
  /** Czego nie udało się wczytać: wtedy nie wolno napisać „Wszystko załatwione” */
  const [failed, setFailed] = useState<string[]>([])
  const [due, setDue] = useState<DueRow[]>([])
  const [ksefOpen, setKsefOpen] = useState(0)
  const [statements, setStatements] = useState(0)
  const [done, setDone] = useState(0)
  const [noteFor, setNoteFor] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const fileFor = useRef<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    const [m, s, q, b] = await Promise.all([
      fetch(`/api/braki?company_id=${encodeURIComponent(companyId)}`, { cache: 'no-store' }).catch(() => null),
      fetch(`/api/client/month-summary?company_id=${encodeURIComponent(companyId)}&month=${thisMonth()}`, {
        cache: 'no-store',
      }).catch(() => null),
      fetch(`/api/ksef/client-questions?company_id=${encodeURIComponent(companyId)}`, { cache: 'no-store' }).catch(
        () => null,
      ),
      fetch(`/api/invoicing/bank/statements?company_id=${encodeURIComponent(companyId)}`, { cache: 'no-store' }).catch(
        () => null,
      ),
    ])
    const read = (r: Response | null) => (r?.ok ? r.json().catch(() => null) : null)
    const [md, sd, qd, bd] = await Promise.all([read(m), read(s), read(q), read(b)])
    // 403 = ta osoba nie ma dostępu do tej części, więc jej to nie dotyczy
    const bad = (r: Response | null, json: unknown) => r?.status !== 403 && !json
    setFailed(
      [
        bad(m, md) && 'brakujące dokumenty',
        bad(s, sd) && 'kwoty do zapłaty',
        bad(q, qd) && 'pytania o faktury z KSeF',
        bad(b, bd) && 'wyciągi z banku',
      ].filter((x): x is string => !!x),
    )
    setStatements(Number(bd?.missing) || 0)
    setMissing((md?.items ?? []) as MissingItem[])
    setDue(((sd?.due ?? []) as DueRow[]).filter(r => left(r) > 0.005 && !r.client_paid_at))
    setKsefOpen(Array.isArray(qd?.items) ? qd.items.length : 0)
  }, [companyId])
  useEffect(() => {
    void load()
  }, [load])

  // Link z „Do zrobienia dziś” wskazuje sekcję (#po-terminie…), a sekcje są dopiero po wczytaniu danych
  const ready = missing !== null
  useEffect(() => {
    if (ready && window.location.hash) document.getElementById(window.location.hash.slice(1))?.scrollIntoView()
  }, [ready])

  const patch = async (i: MissingItem, payload: Record<string, unknown>, ok: string) => {
    const r = await fetch('/api/braki', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ company_id: companyId, id: i.id, ...payload }),
    })
    if (!r.ok) {
      toast.error((await r.json().catch(() => ({}))).error ?? 'Nie udało się zapisać')
      return false
    }
    toast.success(ok)
    setDone(d => d + 1)
    return true
  }

  const upload = async (files: FileList | null) => {
    const item = missing?.find(i => i.id === fileFor.current)
    if (!files?.length || !item) return
    setBusy(item.id)
    try {
      let lastDoc: string | null = null
      for (const file of Array.from(files)) {
        const fd = new FormData()
        await appendUploadFile(fd, companyId, file)
        fd.append('companyId', companyId)
        fd.append('documentType', item.kind === 'bank_statement' ? 'bank_statement' : 'other')
        fd.append('description', `Do listy braków: ${missingLine(item)}`.slice(0, 500))
        const res = await fetch('/api/documents/upload', { method: 'POST', body: fd })
        const data = await res.json().catch(() => ({}))
        if (!res.ok || !data.success) {
          toast.error(`${file.name}: ${data.error || 'nie udało się przesłać'}`)
          continue
        }
        lastDoc = (data.document?.id as string | undefined) ?? lastDoc
      }
      if (lastDoc)
        await patch(item, { status: 'delivered', document_id: lastDoc }, 'Dziękujemy! Plik trafił do księgowej.')
      await load()
    } finally {
      setBusy(null)
      fileFor.current = null
      if (fileInput.current) fileInput.current.value = ''
    }
  }

  const notNeeded = async (i: MissingItem) => {
    if (!note.trim()) return toast.error('Napisz krótko, dlaczego (np. „to prywatny przelew”)')
    setBusy(i.id)
    try {
      if (await patch(i, { status: 'not_needed', client_note: note }, 'Przekazane księgowej')) {
        setNoteFor(null)
        setNote('')
        await load()
      }
    } finally {
      setBusy(null)
    }
  }

  const markPaid = async (r: DueRow) => {
    setBusy(r.id)
    try {
      const res = await fetch('/api/tax-obligations/confirm-paid', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company_id: companyId, ids: [r.id] }),
      })
      if (!res.ok) return toast.error((await res.json().catch(() => ({}))).error ?? 'Nie udało się zapisać')
      toast.success('Dziękujemy! Księgowa dostała potwierdzenie zapłaty.')
      setDone(d => d + 1)
      await load()
    } finally {
      setBusy(null)
    }
  }

  if (missing === null)
    return (
      <div className="flex min-h-[40vh] items-center justify-center" aria-busy="true">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-label="Wczytywanie" />
      </div>
    )

  const dueGroups = splitTaxDue(due, new Date().toLocaleDateString('sv-SE'))
  const open = missing.length + due.length + ksefOpen + statements
  const p = needsProgress(open, done)

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="rounded-2xl border bg-card p-5 shadow-sm">
        <p className="text-sm text-muted-foreground">{companyName}</p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight">Czego od Ciebie potrzebujemy</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Wszystko, o co prosi księgowa, w jednym miejscu. Załatw pozycję tutaj – księgowa od razu to zobaczy.
        </p>
        {open > 0 ? (
          <div className="mt-4 space-y-1.5">
            <div className="flex items-baseline justify-between text-sm">
              <span className="font-medium">{p.label}</span>
              <span className="text-muted-foreground">{p.percent}%</span>
            </div>
            <Progress value={p.percent} aria-label="Postęp" />
          </div>
        ) : failed.length > 0 ? null : (
          <div className="mt-4 flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300">
            <CheckCircle2 className="h-4 w-4" /> Wszystko załatwione. Dziękujemy!
          </div>
        )}
        {failed.length > 0 && (
          <div
            role="status"
            className="mt-4 flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-200"
          >
            <span>Nie udało się sprawdzić: {failed.join(', ')}.</span>
            <Button size="sm" variant="outline" onClick={() => void load()}>
              Spróbuj ponownie
            </Button>
          </div>
        )}
      </div>

      <div id={NEEDS_ANCHOR.ksef} className="scroll-mt-20">
        <ClientKsefQuestionsCard companyId={companyId} />
      </div>

      {statements > 0 && (
        <div id={NEEDS_ANCHOR.statements} className="scroll-mt-20">
          <BankStatementsCard
            companyId={companyId}
            onlyMissing
            onUploaded={() => {
              setDone(d => d + 1)
              void load()
            }}
          />
        </div>
      )}

      {missing.length > 0 && (
        <Card id={NEEDS_ANCHOR.docs} className="scroll-mt-20">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <FileWarning className="h-4 w-4 text-rose-600" /> Brakujące dokumenty ({missing.length})
            </CardTitle>
            <CardDescription>
              „Wgraj plik” – zdjęcie albo PDF trafia do „Moje dokumenty” i zamyka pozycję. Jeśli coś nie dotyczy firmy,
              kliknij „Nie mam / nie dotyczy”.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <input
              ref={fileInput}
              type="file"
              multiple
              accept="image/*,application/pdf,.xml,.csv,.xlsx,.xls,.sta,.mt940,.txt"
              className="hidden"
              aria-hidden
              tabIndex={-1}
              onChange={e => upload(e.target.files)}
            />
            <ul className="space-y-2">
              {missing.map(i => (
                <li key={i.id} className="rounded-lg border bg-background px-3 py-2.5 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="min-w-0 flex-1">
                      <span className="mr-1 text-xs text-muted-foreground">{monthLabelPl(`${i.month}-01`)} ·</span>
                      {missingLine(i)}
                    </span>
                    <Button
                      size="sm"
                      disabled={busy !== null}
                      onClick={() => {
                        fileFor.current = i.id
                        fileInput.current?.click()
                      }}
                    >
                      {busy === i.id ? (
                        <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Upload className="mr-1 h-3.5 w-3.5" />
                      )}
                      Wgraj plik
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy !== null}
                      onClick={() => setNoteFor(noteFor === i.id ? null : i.id)}
                    >
                      Nie mam / nie dotyczy
                    </Button>
                  </div>
                  {noteFor === i.id && (
                    <div className="mt-2 flex gap-2">
                      <Input
                        autoFocus
                        aria-label="Dlaczego nie dotyczy"
                        placeholder="Dlaczego? np. prywatny zakup, zwrot od kolegi"
                        value={note}
                        onChange={e => setNote(e.target.value)}
                        onKeyDown={e => e.key === 'Enter' && notNeeded(i)}
                      />
                      <Button size="sm" disabled={busy !== null} onClick={() => notNeeded(i)}>
                        Wyślij
                      </Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      {due.length > 0 && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <BanknoteIcon className="h-4 w-4 text-orange-700 dark:text-orange-400" /> Do zapłaty ({due.length})
            </CardTitle>
            <CardDescription>
              Kwoty przekazane przez księgową. Po przelewie kliknij „Zapłacone” – księgowa dostanie potwierdzenie. Dane
              do przelewu są na Panelu klienta.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {(
                [
                  [NEEDS_ANCHOR.late, 'Po terminie', dueGroups.late],
                  [NEEDS_ANCHOR.soon, `W ciągu ${TAX_SOON_DAYS} dni`, dueGroups.soon],
                  ['pozniej', 'Później', dueGroups.later],
                ] as const
              ).map(
                ([id, title, rows]) =>
                  rows.length > 0 && (
                    <section key={id} id={id} className="scroll-mt-20 space-y-2">
                      <h3
                        className={`text-sm font-medium ${id === NEEDS_ANCHOR.late ? 'text-rose-700 dark:text-rose-400' : ''}`}
                      >
                        {title} ({rows.length})
                      </h3>
                      <ul className="space-y-2">
                        {rows.map(r => (
                          <li
                            key={r.id}
                            className="flex flex-wrap items-center gap-2 rounded-lg border bg-background px-3 py-2.5 text-sm"
                          >
                            <span className="min-w-0 flex-1">
                              <span className="font-medium">{DUE_LABEL[r.tax_type] ?? r.tax_type}</span> ·{' '}
                              {pln(left(r))} · termin {plDate(r.due_date)}
                            </span>
                            <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => markPaid(r)}>
                              Zapłacone
                            </Button>
                          </li>
                        ))}
                      </ul>
                    </section>
                  ),
              )}
            </div>
            <Button asChild variant="link" className="mt-1 px-0">
              <Link href="/client">Dane do przelewu na Panelu klienta</Link>
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
