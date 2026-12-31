'use client'

import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'
import { Loader2, Mail } from 'lucide-react'
import { toast } from 'sonner'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { levelOf, nextMailLevel, type MailLevel, type TeamMailbox } from '@/lib/mail/team-access-core'
import { TMT } from '@/lib/mail/team-access-texts'
import { MATRIX_TEXTS } from '@/lib/team-access-texts'

/** Klucz adresu MiSK firmy na liście skrzynek (to nie jest podłączona skrzynka, tylko dostęp tak / nie). */
const MISK = 'misk'

interface MiskPerson {
  user_id: string
  fixed: boolean
  allowed: boolean
}
interface MiskInbox {
  address: string
  people: MiskPerson[]
}

/** Zmiany wybrane w oknie: id skrzynki → poziom. Skrzynki bez wpisu zostają bez zmian. */
export type MailPicks = Record<string, MailLevel>

export interface TeamMailAccess {
  boxes: TeamMailbox[] | null
  misk: MiskInbox | null
  save: (userId: string, picks: MailPicks) => Promise<void>
}

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, cache: 'no-store', headers: { 'Content-Type': 'application/json' } })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error((data as { error?: string }).error || MATRIX_TEXTS.saveError)
  return data as T
}

/** Poziomy skrzynek do wysłania na serwer (bez adresu MiSK, który ma własny zapis). */
export const mailGrants = (picks: MailPicks) =>
  Object.entries(picks)
    .filter(([id]) => id !== MISK)
    .map(([id, level]) => ({ id, level }))

/** Skrzynki firmy i dostęp osób. canMisk: Właściciel, tylko on zmienia dostęp do adresu MiSK firmy. */
export function useTeamMailAccess(companyId: string, enabled: boolean, canMisk: boolean): TeamMailAccess {
  const [boxes, setBoxes] = useState<TeamMailbox[] | null>(null)
  const [misk, setMisk] = useState<MiskInbox | null>(null)
  useEffect(() => {
    let alive = true
    setBoxes(null)
    setMisk(null)
    if (!enabled) return
    api<{ mailboxes: TeamMailbox[] }>(`/api/team/mailboxes?companyId=${encodeURIComponent(companyId)}`)
      .then(r => alive && setBoxes(r.mailboxes))
      .catch(() => null) // bez listy skrzynek reszta Dostępów firmy działa normalnie
    if (canMisk)
      api<{ available: boolean; address?: string; people?: MiskPerson[] }>(
        `/api/poczta/misk-inbox?companyId=${encodeURIComponent(companyId)}&people=1`,
      )
        .then(r => alive && r.available && r.people && setMisk({ address: r.address ?? '', people: r.people }))
        .catch(() => null)
    return () => {
      alive = false
    }
  }, [companyId, enabled, canMisk])

  const save = useCallback(
    async (userId: string, picks: MailPicks) => {
      const mailboxes = mailGrants(picks)
      if (mailboxes.length) {
        const r = await api<{ mailboxes: TeamMailbox[] }>('/api/team/mailboxes', {
          method: 'PUT',
          body: JSON.stringify({ companyId, userId, mailboxes }),
        })
        setBoxes(r.mailboxes)
      }
      if (picks[MISK]) {
        const r = await api<{ people: MiskPerson[] }>('/api/poczta/misk-inbox', {
          method: 'PUT',
          body: JSON.stringify({ companyId, changes: [{ userId, allowed: picks[MISK] !== 'none' }] }),
        })
        setMisk(m => (m ? { ...m, people: r.people } : m))
      }
    },
    [companyId],
  )
  return { boxes, misk, save }
}

const elsewhereText = (b: TeamMailbox) => (b.elsewhere ? TMT.elsewhere(b.elsewhere) : TMT.elsewhereUnknown)
const note = (b: TeamMailbox) =>
  b.elsewhere !== null ? elsewhereText(b) : b.owner_name ? TMT.sharedBy(b.owner_name) : (b.label ?? '')

/** Okno „Zmień uprawnienia” / „Zaproś osobę”: wybór skrzynek dla osoby. userId null = zaproszenie. */
export function MailAccessPicker({
  mail,
  userId,
  picks,
  onChange,
}: {
  mail: TeamMailAccess
  userId: string | null
  picks: MailPicks
  onChange: (picks: MailPicks) => void
}) {
  if (!mail.boxes) return null
  // W zaproszeniu tylko własne skrzynki; przy osobie także cudze, które ktoś jej już udostępnił (do wglądu)
  const boxes = mail.boxes.filter(b => b.mine || (userId && levelOf(b, userId) !== 'none'))
  const person = userId ? mail.misk?.people.find(p => p.user_id === userId) : undefined
  const row = (
    key: string,
    name: string,
    sub: string,
    value: MailLevel,
    levels: MailLevel[],
    disabled: boolean,
    title?: string,
  ) => (
    <div key={key} className="flex items-center justify-between gap-2 px-2 py-1.5">
      <span className="min-w-0">
        <span className="block break-all text-xs">{name}</span>
        {sub && <span className="block text-[11px] text-muted-foreground">{sub}</span>}
      </span>
      <Select value={value} disabled={disabled} onValueChange={v => onChange({ ...picks, [key]: v as MailLevel })}>
        <SelectTrigger className="h-7 w-[150px] shrink-0 text-xs" aria-label={name} title={title}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {levels.map(l => (
            <SelectItem key={l} value={l}>
              {TMT.levels[l]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
  return (
    <div className="space-y-1.5" data-testid="mail-access-picker">
      <Label className="flex items-center gap-1.5">
        <Mail className="h-4 w-4" /> {TMT.title}
      </Label>
      <p className="text-xs text-muted-foreground">{userId ? TMT.hint : TMT.hintInvite}</p>
      {(boxes.length > 0 || person) && (
        <div className="divide-y rounded-md border">
          {boxes.map(b =>
            row(
              b.id,
              b.email,
              note(b),
              picks[b.id] ?? (userId ? levelOf(b, userId) : 'none'),
              ['none', 'view', 'full'],
              !b.mine || b.elsewhere !== null,
              b.mine ? undefined : TMT.notMine,
            ),
          )}
          {person &&
            row(
              MISK,
              mail.misk!.address,
              TMT.miskAddress,
              picks[MISK] ?? (person.allowed ? 'full' : 'none'),
              ['none', 'full'],
              person.fixed,
            )}
        </div>
      )}
      {mail.boxes.some(b => b.mine) ? (
        <p className="text-xs text-muted-foreground">{TMT.levelsHint}</p>
      ) : (
        <p className="text-xs text-muted-foreground">
          {TMT.noMailboxes}{' '}
          <Link href="/poczta" className="font-medium text-primary underline">
            {TMT.openMail}
          </Link>
        </p>
      )}
    </div>
  )
}

interface MatrixPerson {
  id: string
  user_id: string
  name: string
}

/** Wiersze „Skrzynki e-mail” w zestawieniu „Kto ma jaki dostęp”; klik zmienia poziom i zapisuje od razu. */
export function MailMatrixRows({
  people,
  mail,
  icon,
}: {
  people: MatrixPerson[]
  mail: TeamMailAccess
  icon: (level: MailLevel) => React.ReactNode
}) {
  const [busy, setBusy] = useState<string | null>(null)
  if (!mail.boxes || (!mail.boxes.length && !mail.misk)) return null
  const set = async (p: MatrixPerson, key: string, level: MailLevel) => {
    setBusy(`${p.id}:${key}`)
    try {
      await mail.save(p.user_id, { [key]: level })
      toast.success(TMT.saved(p.name))
    } catch (e) {
      toast.error(e instanceof Error ? e.message : MATRIX_TEXTS.saveError)
    } finally {
      setBusy(null)
    }
  }
  const cell = (p: MatrixPerson, key: string, level: MailLevel, next: MailLevel, locked: string | null) => (
    <td key={`${p.id}:${key}`} className="px-2 py-1 text-center">
      <button
        type="button"
        disabled={!!locked || !!busy}
        title={
          locked
            ? `${TMT.levels[level]} · ${locked}`
            : `${TMT.levels[level]} · ${MATRIX_TEXTS.clickNext}: ${TMT.levels[next]}`
        }
        className="inline-flex h-7 w-7 items-center justify-center rounded hover:bg-muted disabled:cursor-default disabled:hover:bg-transparent"
        onClick={() => set(p, key, next)}
      >
        {busy === `${p.id}:${key}` ? <Loader2 className="h-4 w-4 animate-spin" /> : icon(level)}
      </button>
    </td>
  )
  const name = (title: string, sub: string) => (
    <td className="sticky left-0 z-10 bg-background px-3 py-1.5 text-xs">
      <span className="break-all">{title}</span>
      {sub && <span className="block text-[11px] text-muted-foreground">{sub}</span>}
    </td>
  )
  return (
    <>
      <tr>
        <td
          colSpan={people.length + 1}
          className="bg-muted/30 px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground"
        >
          {TMT.title}
        </td>
      </tr>
      {mail.boxes.map(b => (
        <tr key={b.id} className="border-t">
          {name(b.email, note(b))}
          {people.map(p => {
            const level = levelOf(b, p.user_id)
            const locked =
              p.user_id === b.owner_id
                ? TMT.owner
                : !b.mine
                  ? TMT.notMine
                  : b.elsewhere !== null
                    ? elsewhereText(b)
                    : null
            return cell(p, b.id, level, nextMailLevel(level), locked)
          })}
        </tr>
      ))}
      {mail.misk && (
        <tr className="border-t">
          {name(mail.misk.address, TMT.miskAddress)}
          {people.map(p => {
            const m = mail.misk!.people.find(x => x.user_id === p.user_id)
            const on = !!m?.allowed
            return cell(p, MISK, on ? 'full' : 'none', on ? 'none' : 'full', !m || m.fixed ? MATRIX_TEXTS.locked : null)
          })}
        </tr>
      )}
    </>
  )
}
