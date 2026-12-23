import { putPrivateFile } from '@/lib/storage/private-blob'
import { analyzeDocument } from '@/lib/documents/analyze'
import {
  ENTRY_KIND_LABEL,
  fmtHours,
  formatHistory,
  historyRequest,
  isHelpRequest,
  matchProject,
  norm,
  parseWorkMessage,
  periodRange,
  photoKindFromCaption,
  plDate,
  todayWarsaw,
  workDescription,
  workerHelp,
  type EntryKind,
  type ProjectMatch,
} from '@/lib/site-workers/core'
import { assignEntries, insertEntry, lastWorkerCompany, recentUnassigned, weekHours, workerHistory, workerMemberships, type SiteEntryFile, type WorkerMembership } from '@/lib/site-workers/service'
import type { WaMedia, WaResult } from './router'

/**
 * MiSKA dla pracowników na budowach (moduł „Pracownicy na budowach”).
 * Numer z kartoteki pracowników firmy (bez konta w aplikacji) pisze do MiSKI:
 *   „Zielone 8h wylewka” → godziny na budowie, zdjęcie z podpisem → rachunek / problem / postęp prac,
 *   „historia [dziś|tydzień|miesiąc]” → jego własne godziny, „pomoc” → instrukcja.
 * Liczy się budowa NAPISANA w wiadomości; bez niej wpis zapisujemy jako „bez budowy” (nie jest rozliczany) i dopytujemy.
 * Pracownik widzi wyłącznie swoje wpisy.
 */

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf']

export interface SiteWorkerRoute {
  company: { id: string; name: string }
  run: (messageId: string | null) => Promise<WaResult>
}

interface Decision {
  m: WorkerMembership
  match: ProjectMatch
}

/** Wybór firmy (numer może pracować w kilku) i budowy z tekstu. */
function decide(memberships: WorkerMembership[], text: string, lastCompanyId: string | null): Decision {
  const scored = memberships.map(m => ({ m, match: matchProject(text, m.projects, m.assignedIds) }))
  const hit = scored.find(s => s.match.project) ?? scored.find(s => s.match.ambiguous.length)
  if (hit) return hit
  const last = scored.find(s => s.m.company.id === lastCompanyId)
  return last ?? scored[0]
}

function ambiguousReply(match: ProjectMatch): string {
  return `❓ Pasuje kilka budów: ${match.ambiguous.map(p => p.name).join(', ')}. Napisz pełniej nazwę budowy.`
}

const noProjectReply = (m: WorkerMembership) =>
  `❓ Nie napisałeś, na której budowie. Bez budowy wpis się nie liczy.\nOdpisz samą nazwą budowy${m.projects.length ? ` (np. „${m.projects.find(p => m.assignedIds.includes(p.id))?.name ?? m.projects[0].name}”)` : ''}, a przypiszę go.`

/**
 * Czy obsłużyć wiadomość jako wpis pracownika. Dla numeru bez konta w aplikacji – zawsze.
 * Numer, który jest też kontem (np. właściciel sam pracuje na budowie): tylko godziny, historia albo zdjęcie z nazwą budowy,
 * reszta idzie zwykłą drogą (dokumenty, MiSKA).
 */
export async function prepareSiteWorker(opts: { phone: string; text: string; media: WaMedia[]; isUser: boolean }): Promise<SiteWorkerRoute | null> {
  const memberships = await workerMemberships(opts.phone).catch(() => [])
  if (!memberships.length) return null
  const text = opts.text.trim()
  const today = todayWarsaw()
  const parsed = parseWorkMessage(text, today)
  const lastCompanyId = memberships.length > 1 ? await lastWorkerCompany(memberships.map(m => m.worker.id)) : null
  const d = decide(memberships, parsed.rest, lastCompanyId)
  const history = historyRequest(text)
  const files = opts.media.filter(x => x.bytes && IMAGE_TYPES.includes(x.contentType))

  if (opts.isUser) {
    const take = parsed.hours !== null || (history && /\bgodzin|\bhistori/.test(norm(text))) || (files.length > 0 && !!d.match.project)
    if (!take) return null
  }

  const { m, match } = d
  const worker = m.worker
  return {
    company: { id: m.company.id, name: m.company.name },
    run: async messageId => {
      // Historia: tylko własne wpisy
      if (history && parsed.hours === null && !files.length) {
        const r = periodRange(history, today)
        const rows = await workerHistory(worker.id, r.from, r.to)
        return { intent: 'site_history', reply: formatHistory(r.label, rows) }
      }
      if (isHelpRequest(text) && !files.length) {
        const names = m.projects.filter(p => m.assignedIds.includes(p.id)).map(p => p.name)
        return { intent: 'site_help', reply: workerHelp(m.company.name, names) }
      }

      // Samo zdjęcie / pliki
      if (files.length) {
        const captionKind = photoKindFromCaption(text)
        const description = workDescription(parsed.rest, match.used)
        const ack = match.project
          ? `📷 Zapisuję ${files.length > 1 ? `${files.length} zdjęcia` : 'zdjęcie'} do budowy ${match.project.name}…`
          : '📷 Zapisuję zdjęcie…'
        return {
          intent: 'site_photo',
          reply: captionKind === 'receipt' || captionKind === null ? ack : '',
          background: async () => {
            const stored: SiteEntryFile[] = []
            const ym = today.slice(0, 7).replace('-', '/')
            for (let i = 0; i < files.length; i++) {
              const f = files[i]
              const ext = f.contentType === 'application/pdf' ? 'pdf' : f.contentType.split('/')[1] || 'jpg'
              const name = `budowa-${today}-${Date.now()}-${i}.${ext}`
              const path = `documents/${m.company.id}/budowy/${ym}/${name}`
              const blob = await putPrivateFile(path, Buffer.from(f.bytes!), f.contentType)
              stored.push({ path: blob.pathname, url: blob.url, mime: f.contentType, name })
            }
            let kind: EntryKind = captionKind ?? 'progress'
            let amount: number | null = null
            let counterparty: string | null = null
            // Rachunek albo zdjęcie bez podpisu: odczyt AI (kwota, sprzedawca; czy to w ogóle paragon/faktura)
            if (captionKind === 'receipt' || captionKind === null) {
              const a = await analyzeDocument({
                file: { bytes: files[0].bytes!, mime: files[0].contentType, name: stored[0].name },
                company: { name: m.company.name, nip: m.company.nip },
                hint: [text],
                companyId: m.company.id,
              }).catch(() => null)
              if (a && (a.kind === 'receipt' || a.kind === 'invoice' || captionKind === 'receipt')) {
                kind = 'receipt'
                amount = a.amount
                counterparty = a.counterparty
              }
            }
            const entry = await insertEntry({
              company_id: m.company.id,
              worker_id: worker.id,
              project_id: match.project?.id ?? null,
              work_date: parsed.date,
              kind,
              hours: null,
              description,
              files: stored,
              amount,
              counterparty,
              raw_text: text || null,
              whatsapp_message_id: messageId,
            })
            const label = ENTRY_KIND_LABEL[entry.kind]
            const money = amount !== null ? `: ${counterparty ? `${counterparty} ` : ''}${amount.toLocaleString('pl-PL', { minimumFractionDigits: 2 })} грн` : ''
            if (!match.project) return `${label} zapisany${money}, ale ${match.ambiguous.length ? ambiguousReply(match).slice(2) : noProjectReply(m).slice(2)}`
            if (kind === 'receipt') return `🧾 Rachunek do budowy ${match.project.name}${money}. Biuro go przejrzy.`
            if (kind === 'problem') return `⚠️ Problem zgłoszony na budowie ${match.project.name}. Biuro go zobaczy w dzienniku budowy.`
            return `✅ Zdjęcie postępu prac zapisane: ${match.project.name}.`
          },
        }
      }

      // Godziny
      if (parsed.hours !== null) {
        if (match.ambiguous.length) return { intent: 'site_hours', reply: ambiguousReply(match) }
        const description = workDescription(parsed.rest, match.used)
        await insertEntry({
          company_id: m.company.id,
          worker_id: worker.id,
          project_id: match.project?.id ?? null,
          work_date: parsed.date,
          kind: 'hours',
          hours: parsed.hours,
          description,
          raw_text: text,
          whatsapp_message_id: messageId,
        })
        if (!match.project) return { intent: 'site_hours', reply: noProjectReply(m) }
        const r = periodRange('week', today)
        const week = await weekHours(worker.id, r.from, r.to)
        return {
          intent: 'site_hours',
          reply: `✅ Zapisane: ${match.project.name}\n${plDate(parsed.date)} · ${fmtHours(parsed.hours)}${description ? ` · ${description}` : ''}\nW tym tygodniu zgłosiłeś ${fmtHours(Math.round(week * 100) / 100)} (biuro je zweryfikuje).`,
        }
      }

      // Sama nazwa budowy: przypina ostatnie wpisy bez budowy (2 h)
      if (match.project) {
        const pending = await recentUnassigned(worker.id)
        if (pending.length) {
          await assignEntries(pending.map(e => e.id), match.project.id)
          return { intent: 'site_assign', reply: `✅ Przypisane do budowy ${match.project.name}: ${pending.length === 1 ? '1 wpis' : `${pending.length} wpisy`}.` }
        }
        if (text.length > 3) {
          // Notatka z budowy (bez godzin) – trafia do dziennika
          const description = workDescription(parsed.rest, match.used)
          if (description && description.length > 3) {
            await insertEntry({ company_id: m.company.id, worker_id: worker.id, project_id: match.project.id, work_date: parsed.date, kind: 'note', description, raw_text: text, whatsapp_message_id: messageId })
            return { intent: 'site_note', reply: `📝 Notatka zapisana w dzienniku budowy ${match.project.name}. Godzin nie podałeś – dopisz np. „${match.project.name} 8h”.` }
          }
        }
      }
      if (match.ambiguous.length) return { intent: 'site_unknown', reply: ambiguousReply(match) }
      const names = m.projects.filter(p => m.assignedIds.includes(p.id)).map(p => p.name)
      return { intent: 'site_help', reply: workerHelp(m.company.name, names) }
    },
  }
}
