'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useState } from 'react'
import { Check, ClipboardCheck, Copy, Loader2, Mail, MessageCircle, Send, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/http/client'
import { waPhone } from '@/lib/hr/contracts/esign'
import { statementEffect, type ZusStatement } from '@/lib/hr/contracts/templates'
import { FIELD_LABELS, fieldValueText, type StatementChange } from '@/lib/hr/contracts/statement-update'

export interface StatementChangeRow {
  id: string
  worker_id: string
  statement: ZusStatement
  changes: StatementChange[]
  status: 'pending' | 'approved' | 'rejected' | 'replaced'
  submitted_at: string
  decided_at: string | null
  note: string | null
}

const STATUS = {
  pending: 'do zatwierdzenia',
  approved: 'zatwierdzone',
  rejected: 'odrzucone',
  replaced: 'zastąpione nowszym',
}
const day = (iso: string) => new Date(iso).toLocaleDateString(APP_LOCALE)

/** Odpowiedzi, które nie zmieniają pól kartoteki, ale księgowa powinna je widzieć. */
function otherAnswers(s: ZusStatement): string[] {
  const out: string[] = []
  if (s.other_employment === 'yes')
    out.push(
      `umowa o pracę${s.other_employer ? ` (${s.other_employer})` : ''}${s.other_employment_min === 'yes' ? ', co najmniej minimalne' : s.other_employment_min === 'no' ? ', poniżej minimalnego' : ''}`,
    )
  if (s.other_civil === 'yes')
    out.push(
      `inne zlecenie${s.other_civil_min === 'yes' ? ', podstawa co najmniej minimalna' : s.other_civil_min === 'no' ? ', podstawa poniżej minimalnej' : ''}`,
    )
  if (s.business === 'yes')
    out.push(
      `działalność gospodarcza (${s.business_base === 'start' ? 'ulga na start' : s.business_base === 'preferential' ? 'preferencyjne składki' : 'pełne składki'}) – sprawdź, czy z tej umowy należą się składki społeczne`,
    )
  if (s.student === 'yes' && s.school) out.push(`szkoła: ${s.school}`)
  if (s.unemployed === 'yes') out.push('zarejestrowany jako bezrobotny')
  if (s.parental === 'yes') out.push('urlop wychowawczy albo zasiłek macierzyński')
  return out
}

/**
 * Sekcja „Oświadczenie ZUS” w „Edytuj osobę” (zleceniobiorca): link dla osoby do samodzielnej aktualizacji
 * oświadczenia, zmiana do zatwierdzenia (przed → po) i historia zgłoszeń.
 */
export function ZusStatementUpdate({
  companyId,
  workerId,
  defaultPhone,
  onApplied,
}: {
  companyId: string
  workerId: string
  defaultPhone?: string | null
  /** po zatwierdzeniu – nowe wartości pól, żeby „Zapisz” w oknie ich nie nadpisał */
  onApplied: (values: Record<string, boolean | string | null>) => void
}) {
  const [data, setData] = useState<{
    ready: boolean
    history: StatementChangeRow[]
    link: { url: string; expires_at: string } | null
  } | null>(null)
  const [share, setShare] = useState<{ url: string; message: string; expires_at: string } | null>(null)
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState(defaultPhone ?? '')
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(() => {
    api<{ ready: boolean; history: StatementChangeRow[]; link: { url: string; expires_at: string } | null }>(
      `/api/hr/zus-statement?companyId=${encodeURIComponent(companyId)}&workerId=${encodeURIComponent(workerId)}`,
    )
      .then(setData)
      .catch(() => setData({ ready: false, history: [], link: null }))
  }, [companyId, workerId])

  useEffect(() => {
    load()
  }, [load])

  const post = <T,>(body: Record<string, unknown>) =>
    api<T>('/api/hr/zus-statement', { method: 'POST', body: JSON.stringify({ company_id: companyId, ...body }) })

  const makeLink = async (withEmail?: string) => {
    setBusy(withEmail ? 'email' : 'link')
    try {
      const r = await post<{
        url: string
        message: string
        expires_at: string
        phone: string | null
        emailed: boolean
      }>({ action: 'link', worker_id: workerId, email: withEmail })
      setShare(r)
      if (!phone && r.phone) setPhone(r.phone)
      if (r.emailed) toast.success(`Wysłano link na ${withEmail}`)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const decide = async (row: StatementChangeRow, action: 'approve' | 'reject') => {
    setBusy(row.id)
    try {
      await post({ action, id: row.id })
      if (action === 'approve') {
        const values: Record<string, boolean | string | null> = {}
        for (const c of row.changes) values[c.field] = c.after
        onApplied(values)
        toast.success(
          row.changes.length
            ? 'Zatwierdzono – kartoteka zmieniona, rachunki liczą się według nowego oświadczenia'
            : 'Zatwierdzono',
        )
      } else toast.success('Odrzucono – kartoteka bez zmian')
      load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const copy = async () => {
    if (!share) return
    try {
      await navigator.clipboard.writeText(share.message)
      toast.success('Skopiowano wiadomość z linkiem')
    } catch {
      toast.error('Nie udało się skopiować, zaznacz link ręcznie')
    }
  }

  if (!data) return null
  if (!data.ready) return null
  const pending = data.history.find(h => h.status === 'pending')
  const past = data.history.filter(h => h.status === 'approved' || h.status === 'rejected').slice(0, 3)

  return (
    <div className="min-w-0 space-y-3 rounded-lg border p-3">
      <div>
        <p className="font-medium">Oświadczenie ZUS – aktualizacja przez osobę</p>
        <p className="text-xs text-muted-foreground">
          Osoba dostaje link (bez logowania) i sama zaznacza, co się zmieniło. Zmiana czeka tu na zatwierdzenie – do
          tego czasu rachunki liczą się po staremu.
        </p>
      </div>

      {pending && (
        <div className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3 dark:border-amber-800 dark:bg-amber-950/30">
          <p className="text-sm font-medium">Zmiana oświadczenia z {day(pending.submitted_at)} do zatwierdzenia</p>
          {pending.changes.length ? (
            <ul className="space-y-0.5 text-sm">
              {pending.changes.map(c => (
                <li key={c.field}>
                  {FIELD_LABELS[c.field]}:{' '}
                  <span className="text-muted-foreground line-through">{fieldValueText(c.field, c.before)}</span> →{' '}
                  <strong>{fieldValueText(c.field, c.after)}</strong>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">
              Bez zmian w danych do płac – odpowiedzi zgadzają się z kartoteką.
            </p>
          )}
          {otherAnswers(pending.statement).length > 0 && (
            <p className="text-xs text-muted-foreground">
              Inne odpowiedzi: {otherAnswers(pending.statement).join('; ')}.
            </p>
          )}
          {statementEffect({ ...pending.statement, mode: 'new' }) && (
            <p className="text-xs font-medium text-primary">{statementEffect({ ...pending.statement, mode: 'new' })}</p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => decide(pending, 'approve')} disabled={!!busy}>
              {busy === pending.id ? (
                <Loader2 className="mr-1 h-4 w-4 animate-spin" />
              ) : (
                <Check className="mr-1 h-4 w-4" />
              )}{' '}
              Zatwierdź zmianę
            </Button>
            <Button size="sm" variant="outline" onClick={() => decide(pending, 'reject')} disabled={!!busy}>
              <X className="mr-1 h-4 w-4" /> Odrzuć
            </Button>
          </div>
        </div>
      )}

      {past.length > 0 && (
        <ul className="space-y-0.5 text-xs text-muted-foreground">
          {past.map(h => (
            <li key={h.id}>
              <ClipboardCheck className="mr-1 inline h-3 w-3" />
              {day(h.submitted_at)}: {STATUS[h.status]}
              {h.changes.length
                ? ` (${h.changes.map(c => `${FIELD_LABELS[c.field].split(' (')[0].toLowerCase()}: ${fieldValueText(c.field, c.after)}`).join('; ')})`
                : ' (bez zmian w płacach)'}
            </li>
          ))}
        </ul>
      )}

      {!share ? (
        <Button type="button" variant="outline" size="sm" onClick={() => makeLink()} disabled={!!busy}>
          {busy === 'link' ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Send className="mr-1 h-4 w-4" />}{' '}
          Poproś o aktualizację oświadczenia
        </Button>
      ) : (
        <div className="min-w-0 space-y-2">
          <div className="flex min-w-0 gap-2">
            <Input
              className="min-w-0"
              readOnly
              value={share.url}
              onFocus={e => e.target.select()}
              aria-label="Link do oświadczenia"
            />
            <Button
              type="button"
              variant="outline"
              className="shrink-0"
              onClick={copy}
              title="Kopiuj wiadomość z linkiem"
            >
              <Copy className="h-4 w-4" />
            </Button>
          </div>
          <div className="space-y-1">
            <Label htmlFor="zus-st-email" className="text-xs">
              E-mail osoby
            </Label>
            <div className="flex min-w-0 gap-2">
              <Input
                className="min-w-0"
                id="zus-st-email"
                type="email"
                value={email}
                onChange={e => setEmail(e.target.value)}
                placeholder="np. jan@example.com"
              />
              <Button type="button" className="shrink-0" onClick={() => makeLink(email)} disabled={!email || !!busy}>
                {busy === 'email' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
                <span className="ml-1 hidden sm:inline">Wyślij</span>
              </Button>
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="zus-st-phone" className="text-xs">
              WhatsApp
            </Label>
            <div className="flex min-w-0 gap-2">
              <Input
                className="min-w-0"
                id="zus-st-phone"
                value={phone}
                onChange={e => setPhone(e.target.value)}
                placeholder="numer telefonu"
              />
              <Button asChild variant="outline" className="shrink-0">
                <a
                  href={`https://wa.me/${waPhone(phone)}?text=${encodeURIComponent(share.message)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <MessageCircle className="h-4 w-4" />
                  <span className="ml-1 hidden sm:inline">WhatsApp</span>
                </a>
              </Button>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            Link jest ważny do {day(share.expires_at)} i działa wielokrotnie – osoba może go zapisać i wracać, gdy coś
            się zmieni.
          </p>
        </div>
      )}
    </div>
  )
}
