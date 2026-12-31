/**
 * Polecenia właściciela na WhatsAppie (i w czacie MiSKi) do prowadzenia projektów i ludzi:
 *   „nowy projekt Osiedle Lipowe”, „nowa budowa Zielone 8”, „nowe zlecenie Remont łazienki”
 *   „przypisz Jana do Zielone 8 jako brygadzista”, „dodaj Anna Nowak 600 100 200 do Zielone 8”
 *   „zmień rolę Jan na kierownik budowy”, „zdejmij Jana z budowy”
 *   „kto jest na Zielone 8”, „projekty”
 * Tu tylko rozbiór tekstu i dopasowania (bez bazy) – uprawnienia i zapis są w lib/whatsapp/actions/project-team.ts.
 * Rola na projekcie to opis (kto kim jest na budowie). NIE daje uprawnień w aplikacji – te nadaje się w Dostępach firmy.
 */

export type ProjectKind = 'project' | 'site' | 'order'

export type OwnerCommand =
  | { type: 'create_project'; name: string; kind: ProjectKind }
  | {
      type: 'assign'
      verb: 'przypisz' | 'dodaj' | 'przenies'
      person: string
      phone: string | null
      project: string
      role: string | null
    }
  | { type: 'unassign'; person: string }
  | { type: 'set_role'; person: string; role: string }
  | { type: 'team'; project: string | null }

const PL: Record<string, string> = { ą: 'a', ć: 'c', ę: 'e', ł: 'l', ń: 'n', ó: 'o', ś: 's', ź: 'z', ż: 'z' }

/** Małe litery bez polskich znaków, znak po znaku (ta sama długość co tekst wejściowy). */
export function fold(s: string): string {
  return [...s.toLowerCase()].map(c => PL[c] ?? c).join('')
}

/** Spacje w jedną, bez cudzysłowów na brzegach nazw. */
function squash(s: string): string {
  return s.replace(/\s+/g, ' ').trim()
}

const QUOTES = /^[„"'“”«»\s]+|[„"'“”«»\s.!?,;:]+$/g
export function cleanName(s: string): string {
  return squash(s.replace(QUOTES, ''))
}

/** Grupy dopasowania wycięte z oryginału (z wielkimi literami i polskimi znakami). */
function groups(original: string, re: RegExp): (string | null)[] | null {
  const f = fold(original)
  const m = re.exec(f)
  if (!m) return null
  let cursor = m.index
  return m.slice(1).map(g => {
    if (g === undefined) return null
    const at = f.indexOf(g, cursor)
    if (at < 0) return g
    cursor = at + g.length
    return original.slice(at, at + g.length)
  })
}

const PHONE = /(\+?\d[\d\s-]{7,16}\d)/

const KIND: Record<string, ProjectKind> = {
  projekt: 'project',
  budowe: 'site',
  budowa: 'site',
  zlecenie: 'order',
}

/** Słowa, przy których „dodaj … do …” to inne polecenie (koszt, dokument, wiadomość) – nie ruszamy go. */
const OTHER_COMMAND =
  /\b(koszt|wydat|faktur|paragon|rachun|dokument|zdjeci|plik|wiadomosc|notatk|wpis|zl\b|pln\b|\d+[,.]\d{2})/

export function parseOwnerCommand(input: string): OwnerCommand | null {
  const text = squash(input)
  if (!text || text.length > 300 || text.includes('\n')) return null
  const f = fold(text)

  const create = groups(
    text,
    /^(?:prosze\s+)?(?:nowy|nowa|nowe|utworz|zaloz|stworz|dodaj|otworz)\s+(projekt|budowe|budowa|zlecenie)\s*[:\-–]?\s+(.+)$/,
  )
  if (create) {
    const name = cleanName(create[1] ?? '')
    if (!name || name.length > 120 || OTHER_COMMAND.test(fold(name)) || /^(do|dla|w|na)\b/.test(fold(name))) return null
    return { type: 'create_project', name, kind: KIND[fold(create[0] ?? '')] ?? 'project' }
  }

  const role = groups(text, /^(?:zmien|ustaw|nadaj)\s+role\s+(.+?)\s+(?:na|jako)\s+(.+)$/)
  if (role) {
    const person = cleanName(role[0] ?? '')
    const r = cleanRoleName(role[1] ?? '')
    if (!person || !r) return null
    return { type: 'set_role', person, role: r }
  }

  const un = groups(text, /^(?:zdejmij|wypisz|usun)\s+(.+?)\s+z\s+(?:projektu|budowy|zlecenia)\b.*$/)
  if (un) {
    const person = cleanName(un[0] ?? '')
    if (!person || OTHER_COMMAND.test(fold(person))) return null
    return { type: 'unassign', person }
  }

  const assign = groups(
    text,
    /^(przypisz|dodaj|przenies)\s+(.+?)\s+(?:do|na)\s+(?:projektu\s+|projekt\s+|budowy\s+|budowe\s+|budowa\s+|zlecenia\s+)?(.+?)(?:\s+(?:jako|w roli|na stanowisko|rola)\s+(.+))?$/,
  )
  if (assign) {
    const verb = fold(assign[0] ?? '') as 'przypisz' | 'dodaj' | 'przenies'
    let person = assign[1] ?? ''
    if (OTHER_COMMAND.test(fold(person)) || OTHER_COMMAND.test(fold(assign[2] ?? ''))) return null
    const ph = PHONE.exec(person)
    const phone = ph ? ph[1].replace(/[\s-]/g, '') : null
    if (ph) person = person.replace(ph[1], ' ')
    person = cleanName(
      person.replace(/\b(pracownika|pracownik|pracownice|pracownicę|osobe|osobę|tel\.?|telefon|nr)\b/gi, ' '),
    )
    const project = cleanName(assign[2] ?? '')
    if (!person || !project || person.length > 120) return null
    return { type: 'assign', verb, person, phone, project, role: assign[3] ? cleanRoleName(assign[3]) : null }
  }

  const team = groups(
    text,
    /^(?:kto (?:jest|pracuje|jest przypisany) (?:na|do|w)|kto na|zespol|ekipa|pracownicy)(?:\s+(?:projektu|projekcie|budowy|budowie|zlecenia|na))?(?:\s+(.+?))?\s*\??$/,
  )
  if (team) return { type: 'team', project: team[0] ? cleanName(team[0]) || null : null }
  if (/^(?:moje |lista )?(?:projekty|projektow|budowy)\s*\??$/.test(f)) return { type: 'team', project: null }
  return null
}

export const ROLE_NAME_MAX = 60

export function cleanRoleName(s: string): string | null {
  const r = cleanName(s).slice(0, ROLE_NAME_MAX)
  if (!r) return null
  return r.charAt(0).toUpperCase() + r.slice(1)
}

function words(s: string): string[] {
  return fold(s)
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
}

/** Odmiana imion: „Jana” ~ „Jan”, „Annę” ~ „Anna” – porównanie po wspólnym początku (min. 3 litery). */
function wordHit(q: string, w: string): boolean {
  if (q === w) return true
  const n = Math.min(q.length, w.length)
  if (n < 3) return false
  const stem = Math.max(3, n - 1)
  if (q.slice(0, stem) === w.slice(0, stem)) return true
  // krótkie imiona: „Olę” ~ „Ola”, „Ewę” ~ „Ewa” (inna tylko końcówka)
  return n === 3 && Math.abs(q.length - w.length) <= 1 && q.slice(0, 2) === w.slice(0, 2)
}

/**
 * Osoba po imieniu / nazwisku: każde słowo zapytania musi pasować do innego słowa nazwy.
 * Zwraca jedną osobę albo listę pasujących (do dopytania).
 */
export function matchPerson<T extends { name: string }>(query: string, people: T[]): { one: T | null; many: T[] } {
  const q = words(query)
  if (!q.length) return { one: null, many: [] }
  const hits = people.filter(p => {
    const w = words(p.name)
    return q.every(x => w.some(y => wordHit(x, y)))
  })
  if (hits.length === 1) return { one: hits[0], many: [] }
  const exact = hits.filter(p => fold(squash(p.name)) === fold(squash(query)))
  if (exact.length === 1) return { one: exact[0], many: [] }
  return { one: null, many: hits }
}

/**
 * Rola z listy „Ról w firmie” (company_custom_roles) albo gotowych szablonów branży – po nazwie.
 * Gdy nic nie pasuje, rola zostaje opisem wpisanym przez właściciela (np. „Pomocnik”).
 */
export function matchRole(
  text: string,
  customRoles: { id: string; name: string }[],
  templateNames: string[] = [],
): { name: string; custom_role_id: string | null } {
  const q = fold(squash(text))
  const custom =
    customRoles.find(r => fold(squash(r.name)) === q) ??
    customRoles.find(r => {
      const n = fold(squash(r.name))
      return n.startsWith(q) || q.startsWith(n) || words(n).every(w => words(q).some(x => wordHit(x, w)))
    })
  if (custom) return { name: custom.name, custom_role_id: custom.id }
  const tpl = templateNames.find(n => fold(squash(n)) === q) ?? templateNames.find(n => fold(squash(n)).startsWith(q))
  return { name: (tpl ?? cleanRoleName(text) ?? text).slice(0, ROLE_NAME_MAX), custom_role_id: null }
}

/** Projekt po nazwie: dokładna nazwa, potem wszystkie słowa zapytania w nazwie. */
export function matchProjectName<T extends { name: string }>(
  query: string,
  projects: T[],
): { one: T | null; many: T[] } {
  const q = fold(squash(query))
  const exact = projects.filter(p => fold(squash(p.name)) === q)
  if (exact.length === 1) return { one: exact[0], many: [] }
  const qw = words(query)
  if (!qw.length) return { one: null, many: [] }
  const hits = projects.filter(p => {
    const w = words(p.name)
    return qw.every(x => w.some(y => wordHit(x, y)))
  })
  if (hits.length === 1) return { one: hits[0], many: [] }
  return { one: null, many: hits }
}

export const TEAM_WA = {
  forbiddenProjects:
    '🔒 Nie możesz zakładać projektów w tej firmie. Potrzebne jest uprawnienie do faktur i pełny dostęp do modułu Projekty (Firma → Dostępy firmy).',
  forbiddenTeam:
    '🔒 Nie możesz przypisywać ludzi do projektów w tej firmie. Potrzebny jest pełny dostęp do modułu „Pracownicy na budowach” (Firma → Dostępy firmy).',
  moduleOff:
    'Moduł „Pracownicy na budowach” jest wyłączony. Włączysz go w Ustawieniach programu (Moduły → „Pracownicy na budowach”), potem napisz polecenie jeszcze raz.',
  noCompany: '❓ Nie wiem, której firmy to dotyczy. Napisz polecenie z nazwą firmy.',
  created: (name: string, kind: ProjectKind) =>
    `✅ Utworzyłam ${kind === 'site' ? 'budowę' : kind === 'order' ? 'zlecenie' : 'projekt'} „${name}”.\n` +
    `Przypisz ludzi: „przypisz Jan Kowalski do ${name} jako brygadzista” (nowa osoba – dopisz numer telefonu).\n` +
    `Zdjęcia i paragony od przypisanych pracowników trafią do skrzynki projektu (Sprzedaż → Projekty → ${name}) – nic się samo nie księguje.`,
  exists: (name: string) => `ℹ️ Projekt „${name}” już jest. Przypisz do niego ludzi: „przypisz <imię> do ${name}”.`,
  projectNotFound: (q: string, names: string[]) =>
    `❓ Nie znalazłam projektu „${q}”.${names.length ? ` Projekty w toku: ${names.slice(0, 6).join(', ')}.` : ''} Nowy założysz poleceniem „nowy projekt ${q}”.`,
  projectAmbiguous: (names: string[]) =>
    `❓ Pasuje kilka projektów: ${names.slice(0, 6).join(', ')}. Napisz pełniej nazwę.`,
  personNotFound: (q: string) =>
    `❓ Nie znalazłam osoby „${q}” wśród pracowników firmy. Dodaj ją z numerem telefonu: „dodaj ${q} 600 100 200 do <projekt>”.`,
  personAmbiguous: (names: string[]) =>
    `❓ Pasuje kilka osób: ${names.slice(0, 6).join(', ')}. Napisz imię i nazwisko.`,
  personNoPhone: (name: string) =>
    `❓ ${name} nie ma numeru telefonu na koncie, więc MiSKa nie rozpozna jej/jego zdjęć. Dopisz numer: „dodaj ${name} 600 100 200 do <projekt>”.`,
  badPhone:
    'Номер телефону схожий на неправильний. Напишіть його, наприклад, так: 050 123 45 67 або +380 50 123 45 67.',
  assigned: (person: string, project: string, role: string | null, isNew: boolean, moved: string | null) =>
    `✅ ${person}${role ? ` (${role})` : ''} – przypisany do projektu „${project}”.` +
    (moved ? ` Zdjęty z „${moved}”.` : '') +
    (isNew
      ? `\nDodałam tę osobę do pracowników firmy. Wyślij jej zaproszenie: Sprzedaż → Pracownicy na budowach → „Zaproszenie na WhatsApp”.`
      : '') +
    `\nZdjęcia i paragony od tej osoby trafią do skrzynki projektu do Twojej decyzji. Rola to opis na projekcie – nie zmienia dostępów w aplikacji.`,
  roleSet: (person: string, role: string, project: string) =>
    `✅ ${person}: rola „${role}” na projekcie „${project}”. (To opis na projekcie – dostępy w aplikacji bez zmian.)`,
  roleNoProject: (person: string) =>
    `❓ ${person} nie jest teraz przypisany do żadnego projektu. Najpierw: „przypisz ${person} do <projekt> jako <rola>”.`,
  unassigned: (person: string, project: string) => `✅ ${person} zdjęty z projektu „${project}”.`,
  notAssigned: (person: string) => `ℹ️ ${person} nie jest teraz przypisany do żadnego projektu.`,
  error: '⚠️ Nie udało się zapisać. Spróbuj za chwilę albo zrób to w aplikacji: Sprzedaż → Pracownicy na budowach.',
}

export interface TeamRow {
  project: string
  people: { name: string; role: string | null }[]
}

export function formatTeam(rows: TeamRow[], unassigned: string[]): string {
  if (!rows.length && !unassigned.length)
    return 'Brak projektów w toku i pracowników. Załóż projekt: „nowy projekt <nazwa>”.'
  const out = rows.map(
    r =>
      `📁 ${r.project}: ${r.people.length ? r.people.map(p => (p.role ? `${p.name} (${p.role})` : p.name)).join(', ') : 'nikt nie jest przypisany'}`,
  )
  if (unassigned.length) out.push(`👤 Bez projektu: ${unassigned.join(', ')}`)
  return out.join('\n')
}
