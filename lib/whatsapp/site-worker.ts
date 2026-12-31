import { APP_LOCALE } from '@/lib/country'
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
import {
  assignEntries,
  insertEntry,
  lastWorkerCompany,
  recentUnassigned,
  weekHours,
  workerHistory,
  workerMemberships,
  type SiteEntryFile,
  type WorkerMembership,
} from '@/lib/site-workers/service'
import { matchCompanyInText } from './company-match'
import type { WaMedia, WaResult } from './router'

/**
 * MiSKa dla pracowników na budowach (moduł „Pracownicy na budowach”).
 * Numer z kartoteki pracowników firmy (bez konta w aplikacji) pisze do MiSKi:
 *   „Zielone 8h wylewka” → godziny na budowie, zdjęcie z podpisem → rachunek / problem / postęp prac,
 *   „historia [dziś|tydzień|miesiąc]” → jego własne godziny, „pomoc” → instrukcja.
 * Liczy się budowa NAPISANA w wiadomości; bez niej wpis zapisujemy jako „bez budowy” (nie jest rozliczany) i dopytujemy.
 * Wyjątek (od 18.12.2026): ZDJĘCIE / paragon od pracownika przypisanego do jednego projektu trafia do tego projektu
 * samo (project_auto) – odpowiedź samą nazwą innej budowy w ciągu 2 h je przepina. Godziny nadal wymagają nazwy budowy.
 * Wpisy niczego nie księgują: czekają w projekcie („Do przejrzenia”), aż właściciel zdecyduje, co z nimi zrobić.
 * Pracownik widzi wyłącznie swoje wpisy.
 */

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf']

export interface SiteWorkerRoute {
  /** null = numer jest w kilku firmach i z wiadomości nie wiadomo, której dotyczy (nic nie zapisujemy) */
  company: { id: string; name: string } | null
  run: (messageId: string | null) => Promise<WaResult>
}

interface Decision {
  m: WorkerMembership
  match: ProjectMatch
  /** Numer w kilku firmach, a wiadomość pasuje do kilku z nich (albo do żadnej): firmy do wyboru */
  companies?: WorkerMembership[]
}

/**
 * Wybór firmy (numer może pracować w kilku) i budowy z tekstu.
 * Numer pracownika dopisuje firma bez zgody właściciela numeru, więc przy kilku firmach o wyborze nie decyduje
 * kolejność wierszy ani „ostatnia firma” (inna firma mogłaby dopisać ten numer i budowę o tej samej nazwie,
 * i przejmować zdjęcia, rachunki i godziny). Firma musi wynikać z wiadomości: nazwa firmy albo budowa tylko jednej z nich.
 */
function decide(memberships: WorkerMembership[], text: string, lastCompanyId: string | null): Decision {
  const named =
    memberships.length > 1
      ? matchCompanyInText(
          text,
          memberships.map(m => ({ id: m.company.id, name: m.company.name })),
        )
      : null
  const pool = named ? memberships.filter(m => m.company.id === named.id) : memberships
  const scored = pool.map(m => ({ m, match: matchProject(text, m.projects, m.assignedIds) }))
  const projectHits = scored.filter(s => s.match.project)
  if (projectHits.length === 1) return projectHits[0]
  if (projectHits.length > 1) return { ...projectHits[0], companies: projectHits.map(s => s.m) }
  const hit = scored.find(s => s.match.ambiguous.length)
  if (hit && (pool.length === 1 || scored.filter(s => s.match.ambiguous.length).length === 1)) return hit
  if (pool.length === 1) return scored[0]
  // kilka firm, budowa nie rozstrzyga: zapis tylko po wskazaniu firmy; odczyt (historia, pomoc) – ostatnia firma
  const last = scored.find(s => s.m.company.id === lastCompanyId) ?? scored[0]
  return { ...last, companies: pool }
}

const companyChoiceReply = (ms: WorkerMembership[]) =>
  `❓ Цей номер записаний у кількох компаніях: ${ms.map(m => m.company.name).join(', ')}. Нічого не зберегла. ` +
  `Надішліть ще раз із назвою компанії або об’єкта, напр. «${ms[0].company.name} <об’єкт> 8 год».`

function ambiguousReply(match: ProjectMatch): string {
  return `❓ Підходить кілька об’єктів: ${match.ambiguous.map(p => p.name).join(', ')}. Напишіть назву об’єкта повніше.`
}

const noProjectReply = (m: WorkerMembership) =>
  `❓ Ви не написали, на якому об’єкті. Без об’єкта запис не враховується.\nНадішліть лише назву об’єкта${m.projects.length ? ` (np. „${m.projects.find(p => m.assignedIds.includes(p.id))?.name ?? m.projects[0].name}”)` : ''}, і я його припишу.`

/**
 * Czy obsłużyć wiadomość jako wpis pracownika. Dla numeru bez konta w aplikacji – zawsze.
 * Numer, który jest też kontem (np. właściciel sam pracuje na budowie): tylko godziny, historia albo zdjęcie z nazwą budowy,
 * reszta idzie zwykłą drogą (dokumenty, MiSKa).
 */
/** Jedyny projekt w toku, do którego pracownik jest przypisany (do niego idą zdjęcia bez nazwy budowy). */
export function soleAssignedProject(m: Pick<WorkerMembership, 'projects' | 'assignedIds'>) {
  const mine = m.projects.filter(p => m.assignedIds.includes(p.id))
  return mine.length === 1 ? mine[0] : null
}

export async function prepareSiteWorker(opts: {
  phone: string
  text: string
  media: WaMedia[]
  isUser: boolean
  /**
   * Firmy, w których numer z kontem ma rolę „Pracownik” (employee): tam jego zdjęcia bez nazwy budowy też idą
   * do jedynego przypisanego projektu, a nie do dokumentów do księgowania.
   */
  employeeCompanyIds?: string[]
}): Promise<SiteWorkerRoute | null> {
  const memberships = await workerMemberships(opts.phone).catch(() => [])
  if (!memberships.length) return null
  const text = opts.text.trim()
  const today = todayWarsaw()
  const parsed = parseWorkMessage(text, today)
  const lastCompanyId = memberships.length > 1 ? await lastWorkerCompany(memberships.map(m => m.worker.id)) : null
  const d = decide(memberships, parsed.rest, lastCompanyId)
  const history = historyRequest(text)
  const files = opts.media.filter(x => x.bytes && IMAGE_TYPES.includes(x.contentType))

  // Zdjęcie bez nazwy budowy: jedyny projekt, do którego pracownik jest przypisany
  const auto =
    files.length > 0 && !d.match.project && !d.match.ambiguous.length && !d.companies ? soleAssignedProject(d.m) : null

  if (opts.isUser) {
    const employeeHere = (opts.employeeCompanyIds ?? []).includes(d.m.company.id)
    const take =
      parsed.hours !== null ||
      (history && /\bgodzin|\bhistori/.test(norm(text))) ||
      (files.length > 0 && !!d.match.project) ||
      (files.length > 0 && !!auto && employeeHere) ||
      // sama nazwa budowy po zdjęciu (przepięcie) – tylko gdy są świeże wpisy do przepięcia
      (employeeHere && !files.length && !!d.match.project && (await recentUnassigned(d.m.worker.id)).length > 0)
    if (!take) return null
  }

  const { m, match } = d
  const project = match.project ?? auto
  const worker = m.worker
  const readOnly = (history && parsed.hours === null && !files.length) || (isHelpRequest(text) && !files.length)
  // Numer w kilku firmach, a z wiadomości nie wynika która: nic nie zapisujemy w żadnej firmie i pytamy
  if (d.companies && !readOnly) {
    const choices = d.companies
    return { company: null, run: async () => ({ intent: 'site_unknown', reply: companyChoiceReply(choices) }) }
  }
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
        return {
          intent: 'site_photo',
          reply: '',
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
                userId: `worker:${worker.id}`,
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
              project_id: project?.id ?? null,
              project_auto: !match.project && !!auto,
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
            // Zapisane w znanym projekcie: pracownik nie ma nic do zrobienia, więc nie wysyłamy (płatnej) odpowiedzi.
            // Inny projekt niż przypisany: pracownik odpisuje samą nazwą i wpis się przepina.
            if (project) return null
            const label = ENTRY_KIND_LABEL[entry.kind]
            const money =
              amount !== null
                ? `: ${counterparty ? `${counterparty} ` : ''}${amount.toLocaleString('uk-UA', { minimumFractionDigits: 2 })} грн`
                : ''
            return `${label} zapisany${money}, ale ${match.ambiguous.length ? ambiguousReply(match).slice(2) : noProjectReply(m).slice(2)}`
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
          reply: `✅ Записано: ${match.project.name}\n${plDate(parsed.date)} · ${fmtHours(parsed.hours)}${description ? ` · ${description}` : ''}\nЦього тижня ви подали ${fmtHours(Math.round(week * 100) / 100)} (офіс їх перевірить).`,
        }
      }

      // Sama nazwa budowy: przypina ostatnie wpisy bez budowy (2 h)
      if (match.project) {
        const pending = await recentUnassigned(worker.id)
        if (pending.length) {
          await assignEntries(
            pending.map(e => e.id),
            match.project.id,
          )
          return { intent: 'site_assign', reply: '' }
        }
        if (text.length > 3) {
          // Notatka z budowy (bez godzin) – trafia do dziennika
          const description = workDescription(parsed.rest, match.used)
          if (description && description.length > 3) {
            await insertEntry({
              company_id: m.company.id,
              worker_id: worker.id,
              project_id: match.project.id,
              work_date: parsed.date,
              kind: 'note',
              description,
              raw_text: text,
              whatsapp_message_id: messageId,
            })
            return { intent: 'site_note', reply: '' }
          }
        }
      }
      if (match.ambiguous.length) return { intent: 'site_unknown', reply: ambiguousReply(match) }
      const names = m.projects.filter(p => m.assignedIds.includes(p.id)).map(p => p.name)
      return { intent: 'site_help', reply: workerHelp(m.company.name, names) }
    },
  }
}
