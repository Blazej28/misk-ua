/**
 * „Projekt z maila” – czyste funkcje (bez bazy i AI), testowane w tests/project-file-pack.test.ts.
 *
 * Użytkownik daje MiSCe paczkę dokumentów (winmail.dat z Outlooka, e-mail .eml/.msg albo kilka plików naraz).
 * MiSKa rozpakowuje ją, opisuje po ukraińsku, co jest w środku, i PYTA: założyć nowy projekt, dopisać pliki do
 * istniejącego czy tylko zapisać je w „Moich dokumentach”. Nic nie zapisuje, zanim użytkownik nie kliknie.
 */
import { round2 } from '@/lib/utils'
import type { PackAiRaw } from './file-pack-schema'
import { projectCountryLabel, projectCountryOf, type ProjectKind } from '@/lib/invoicing/project-kinds'

/** Pliki, które czat MiSKi traktuje jako paczkę do projektu (cały e-mail). */
export const PACK_CONTAINER_EXT = /\.(dat|eml|msg)$/i

/** Najwyżej tyle plików z jednej paczki trafia do analizy i zapisu. */
export const PACK_MAX_FILES = 25

/** Rodzaje dokumentów w paczce – etykieta po ukraińsku do odpowiedzi MiSKi. */
export const PACK_FILE_KINDS = {
  inquiry: 'запит на пропозицію',
  bill_of_quantities: 'кошторис / відомість обсягів робіт',
  offer: 'комерційна пропозиція',
  contract: 'договір / замовлення',
  schedule: 'графік робіт',
  drawing: 'креслення / план',
  specification: 'технічний опис',
  invoice: 'рахунок',
  protocol: 'акт',
  photo: 'фото',
  correspondence: 'лист / кореспонденція',
  footer: 'зображення з підпису листа',
  other: 'інший документ',
} as const
export type PackFileKind = keyof typeof PACK_FILE_KINDS

export interface PackFileInfo {
  index: number
  name: string
  mime: string
  size: number
  kind: PackFileKind
  title: string | null
  description: string | null
  /** Zaznaczony do zapisu (grafika ze stopki maila – domyślnie nie) */
  include: boolean
}

export interface PackProjectDraft {
  name: string
  kind: ProjectKind
  buyer_name: string | null
  site_address: string | null
  country: string | null
  start_date: string | null
  end_date: string | null
  contract_number: string | null
  notes: string | null
}

export interface PackProjectMatch {
  id: string
  name: string
  kind: string | null
  /** 0–1, im więcej, tym pewniej ten sam projekt */
  score: number
}

export interface PackAnalysis {
  summary: string
  sender: string | null
  project: PackProjectDraft
  files: PackFileInfo[]
  next_step: string | null
  /** Termin złożenia oferty, gdy jest w zapytaniu */
  offer_due_date: string | null
  /** Projekty firmy, do których paczka pasuje (najlepsze pierwsze) */
  matches: PackProjectMatch[]
  /** Wszystkie projekty w toku (do listy „Dopisz do istniejącego”) */
  projects: { id: string; name: string; kind: string | null }[]
  /** Pliki pominięte (nieobsługiwany format, ponad limit) */
  skipped: string[]
}

const isoDate = (v: string | null | undefined) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null)

const kindOf = (v: string | null | undefined): PackFileKind =>
  v && v in PACK_FILE_KINDS ? (v as PackFileKind) : 'other'

/** Zamienia odpowiedź modelu na propozycję (z bezpiecznymi wartościami domyślnymi). */
export function toPackAnalysis(
  raw: PackAiRaw,
  files: { name: string; mime: string; size: number }[],
  opts: { fallbackName: string; skipped?: string[] },
): Omit<PackAnalysis, 'matches' | 'projects'> {
  const p = raw.project ?? null
  const byIndex = new Map((raw.files ?? []).map(f => [f.index, f]))
  const kindRaw = (p?.kind ?? '').toLowerCase()
  const kind: ProjectKind = kindRaw === 'site' || kindRaw === 'order' || kindRaw === 'project' ? kindRaw : 'project'
  const notes = [
    p?.investor ? `Inwestor: ${p.investor}` : null,
    p?.contact ? `Kontakt: ${p.contact}` : null,
    p?.offer_due_date ? `Termin złożenia oferty: ${p.offer_due_date}` : null,
    raw.summary,
  ]
    .filter(Boolean)
    .join('\n')
    .slice(0, 2000)
  return {
    summary: raw.summary ?? 'Nie udało się streścić zawartości – sprawdź pliki poniżej.',
    sender: raw.sender,
    offer_due_date: isoDate(p?.offer_due_date),
    next_step: raw.next_step,
    project: {
      name: (p?.name ?? opts.fallbackName).slice(0, 200) || 'Nowy projekt',
      kind,
      buyer_name: p?.buyer_name ?? null,
      site_address: p?.site_address ?? null,
      country: projectCountryOf(p?.country),
      start_date: isoDate(p?.start_date),
      end_date: isoDate(p?.end_date),
      contract_number: p?.reference ?? null,
      notes: notes || null,
    },
    files: files.map((f, i) => {
      const a = byIndex.get(i + 1)
      const k = kindOf(a?.kind)
      return {
        index: i,
        name: f.name,
        mime: f.mime,
        size: f.size,
        kind: k,
        title: a?.title ?? null,
        description: a?.description ?? null,
        include: k !== 'footer',
      }
    }),
    skipped: opts.skipped ?? [],
  }
}

const words = (s: string | null | undefined) =>
  new Set(
    String(s ?? '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/ß/g, 'ss')
      .split(/[^a-z0-9]+/)
      .filter(w => w.length >= 3 && !STOP.has(w)),
  )
const STOP = new Set([
  'gmbh',
  'spolka',
  'sp',
  'zoo',
  'projekt',
  'budowa',
  'ulica',
  'strasse',
  'str',
  'weg',
  'the',
  'und',
  'dla',
])

/** Projekty, do których paczka może należeć: wspólne słowa w nazwie, adresie i zamawiającym. */
export function matchProjects(
  projects: {
    id: string
    name: string
    kind?: string | null
    site_address?: string | null
    buyer_name?: string | null
  }[],
  draft: Pick<PackProjectDraft, 'name' | 'site_address' | 'buyer_name'>,
): PackProjectMatch[] {
  const want = new Set([...words(draft.name), ...words(draft.site_address)])
  const buyer = words(draft.buyer_name)
  if (!want.size && !buyer.size) return []
  return projects
    .map(p => {
      const have = new Set([...words(p.name), ...words(p.site_address)])
      let hit = 0
      for (const w of want) if (have.has(w)) hit++
      const base = want.size ? hit / Math.min(want.size, Math.max(have.size, 1)) : 0
      const sameBuyer = buyer.size && [...words(p.buyer_name)].some(w => buyer.has(w)) ? 0.15 : 0
      return {
        id: p.id,
        name: p.name,
        kind: p.kind ?? null,
        score: Math.min(1, round2(base + sameBuyer)),
      }
    })
    .filter(m => m.score >= 0.34)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
}

/** „Założyć …”: rodzaj projektu w bierniku */
const NEW_KIND: Record<ProjectKind, string> = {
  project: 'новий проєкт',
  site: 'новий об’єкт',
  order: 'нове замовлення',
  workplace: 'нове місце роботи',
  lodging: 'нове місце проживання',
  cost_center: 'новий центр витрат',
  it: 'новий ІТ-проєкт',
}

const sizeLabel = (b: number) =>
  b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(b / 1024))} KB`

/** Odpowiedź MiSKi w czacie: co jest w środku i pytanie, co z tym zrobić. */
export function packReply(
  a: Pick<
    PackAnalysis,
    'summary' | 'sender' | 'project' | 'files' | 'matches' | 'skipped' | 'offer_due_date' | 'next_step'
  >,
): string {
  const p = a.project
  const lines: string[] = []
  lines.push(`📦 Відкрито пакет, файлів: ${a.files.length}.`)
  if (a.sender) lines.push(`Від: ${a.sender}`)
  lines.push('', a.summary)
  const facts = [
    p.buyer_name ? `Замовник: ${p.buyer_name}` : null,
    p.site_address ? `Місце: ${p.site_address}${p.country ? ` (${projectCountryLabel(p.country)})` : ''}` : null,
    p.start_date || p.end_date ? `Строки: ${p.start_date ?? '?'} – ${p.end_date ?? '?'}` : null,
    a.offer_due_date ? `Пропозиція до: ${a.offer_due_date}` : null,
  ].filter(Boolean)
  if (facts.length) lines.push('', ...facts.map(f => `• ${f}`))
  lines.push('', 'Усередині:')
  for (const f of a.files)
    lines.push(
      `• ${f.name} (${sizeLabel(f.size)}) – ${PACK_FILE_KINDS[f.kind]}${f.description ? `: ${f.description}` : ''}${f.include ? '' : ' (не зберігатиму)'}`,
    )
  if (a.skipped.length) lines.push('', `Пропущено: ${a.skipped.join(', ')}`)
  lines.push('')
  if (a.matches[0])
    lines.push(
      `Схоже на проєкт «${a.matches[0].name}», який у вас уже є. Додати файли до нього чи створити ${NEW_KIND[p.kind]} «${p.name}»?`,
    )
  else lines.push(`Створити ${NEW_KIND[p.kind]} «${p.name}» і додати до нього ці файли?`)
  if (a.next_step) lines.push(`Далі: ${a.next_step}`)
  return lines.join('\n')
}

/** Opis dokumentu zapisany w „Moich dokumentach” (rodzaj, tytuł, opis AI, skąd przyszedł). */
export function packDocDescription(f: Pick<PackFileInfo, 'kind' | 'title' | 'description'>, from: string | null) {
  return [
    `${PACK_FILE_KINDS[f.kind][0].toUpperCase()}${PACK_FILE_KINDS[f.kind].slice(1)}${f.title ? `: ${f.title}` : ''}`,
    f.description,
    from ? `З листа: ${from}` : null,
  ]
    .filter(Boolean)
    .join('\n')
    .slice(0, 2000)
}

/** Prompt dla modelu: pliki są ponumerowane od 1 w tej samej kolejności co lista. */
export function packPrompt(o: {
  companyName: string
  emailText: string
  files: { name: string; mime: string; size: number; note?: string | null }[]
  userNote: string
}): string {
  return [
    `Jesteś MiSKą, asystentką firmy „${o.companyName}” (ukraińska firma).`,
    'Użytkownik dał Ci paczkę dokumentów (zwykle e-mail od kontrahenta z załącznikami). Pliki mogą być po ukraińsku, angielsku, polsku albo w innym języku.',
    'Zadanie: opisz PO UKRAIŃSKU, prostym językiem, co jest w paczce i czego chce nadawca, oraz zaproponuj dane projektu w aplikacji.',
    'Nie wymyślaj danych: czego nie ma w dokumentach, zostaw null. Daty w formacie RRRR-MM-DD.',
    '',
    'Zwróć WYŁĄCZNIE JSON:',
    '{',
    '  "summary": "2–4 zdania: kto, czego chce (np. zapytanie o ofertę na stan surowy), jaki obiekt, do kiedy",',
    '  "sender": "osoba i firma nadawcy",',
    '  "project": {',
    '    "name": "krótka nazwa projektu, np. REWE Berlin Wildhüterweg – stan surowy",',
    '    "kind": "site (budowa) | order (zlecenie) | project",',
    '    "buyer_name": "zamawiający (firma, która zleca nam pracę, np. generalny wykonawca)",',
    '    "investor": "inwestor / Bauherr, jeśli inny niż zamawiający",',
    '    "site_address": "adres budowy/realizacji bez kraju",',
    '    "country": "kraj realizacji po ukraińsku, np. Niemcy",',
    '    "start_date": "początek prac", "end_date": "koniec prac",',
    '    "offer_due_date": "termin złożenia oferty, jeśli podany",',
    '    "reference": "numer zapytania/umowy/projektu nadawcy",',
    '    "contact": "osoba kontaktowa z telefonem i e-mailem"',
    '  },',
    `  "files": [{ "index": 1, "kind": "${Object.keys(PACK_FILE_KINDS).join(' | ')}", "title": "tytuł po ukraińsku", "description": "1–2 zdania po ukraińsku: co zawiera (np. zakres, ilości, skala rysunku)" }],`,
    '  "next_step": "jedno zdanie: co warto zrobić dalej (np. przygotować ofertę z kosztorysu do dnia …)"',
    '}',
    'Logo i obrazki ze stopki maila oznacz kind "footer".',
    '',
    o.userNote ? `DOPISEK UŻYTKOWNIKA: ${o.userNote}` : '',
    o.emailText ? `TREŚĆ E-MAILA:\n${o.emailText}` : 'Brak treści e-maila (same pliki).',
    '',
    'PLIKI (w tej kolejności są też dołączone; PDF-y mogą być skrócone do pierwszych stron):',
    ...o.files.map((f, i) => `${i + 1}. ${f.name} (${f.mime}, ${sizeLabel(f.size)})${f.note ? ` – ${f.note}` : ''}`),
  ]
    .filter(l => l !== null)
    .join('\n')
}
