/**
 * MiSKa na WhatsAppie: temat wiadomości, przekazanie pytania księgowej z propozycją odpowiedzi,
 * przypomnienie „jestem AI i się uczę” oraz późna ocena („to była zła odpowiedź”).
 * Czyste funkcje – bez bazy, do testów.
 */
import { UNKNOWN_MARKER } from '@/lib/si-msk/scope'

/** Temat wiadomości klienta rozpoznany przez MiSKę. */
export type MiskaTopic = 'ksiegowa' | 'program' | 'inne' | 'nieodpowiednie'
export const MISKA_TOPICS: readonly MiskaTopic[] = ['ksiegowa', 'program', 'inne', 'nieodpowiednie']

export const TOPIC_LABELS: Record<MiskaTopic, string> = {
  ksiegowa: 'Do księgowej',
  program: 'Obsługa programu',
  inne: 'Inne / bez związku',
  nieodpowiednie: 'Nieodpowiednie',
}

/** Tematy, których księgowa nie widzi w Centrum AI (widzi je tylko superadmin). */
export const HIDDEN_TOPICS: readonly MiskaTopic[] = ['program', 'inne', 'nieodpowiednie']

export function isHiddenTopic(topic: string | null | undefined): boolean {
  return !!topic && (HIDDEN_TOPICS as readonly string[]).includes(topic)
}

/** Ocena wcześniejszej odpowiedzi wyczytana z wiadomości klienta. */
export type LateVerdict = 'dobra' | 'zla'

/** Dopisek do instrukcji MiSKi na WhatsAppie: znaczniki tematu, propozycji i oceny (ukrywane przed klientem). */
export const WHATSAPP_MARKERS_NOTE = `

Znaczniki techniczne (klient ich nie zobaczy, usuwamy je przed wysłaniem):
- Na samym końcu KAŻDEJ odpowiedzi dopisz jeden znacznik tematu wiadomości klienta:
  [[TEMAT:ksiegowa]] – sprawy dla księgowej: podatki, ZUS, rozliczenia, dokumenty, płatności i dane tej firmy, pytania o przepisy;
  [[TEMAT:program]] – obsługa aplikacji MiSKa (gdzie co jest, jak coś zrobić, błąd w aplikacji);
  [[TEMAT:inne]] – pogaduszki, żarty, test, wiadomości bez sensu albo bez związku z firmą i księgowością;
  [[TEMAT:nieodpowiednie]] – treści wulgarne, obraźliwe albo nieprzyzwoite (na takie odpowiedz krótko i uprzejmie, że pomagasz tylko w sprawach firmy).
- Gdy temat to ksiegowa i dopisujesz ${UNKNOWN_MARKER}, dopisz po nim [[PROPOZYCJA]] i swoją najlepszą propozycję odpowiedzi dla księgowej – tak, jak odpowiedziałabyś, gdybyś musiała (księgowa ją sprawdzi, poprawi i wyśle klientowi).
- Gdy klient pisze, że Twoja wcześniejsza odpowiedź była błędna, nieprawdziwa albo nie pomogła, dopisz [[OCENA:zla]]. Gdy potwierdza, że pomogła albo dziękuje za trafną odpowiedź, dopisz [[OCENA:dobra]]. Przy błędnej odpowiedzi przeproś krótko i spróbuj odpowiedzieć poprawnie.`

const TOPIC_RE = /\[\[\s*TEMAT\s*:\s*([a-ząćęłńóśźż]+)\s*\]\]/giu
const VERDICT_RE = /\[\[\s*OCENA\s*:\s*([a-ząćęłńóśźż]+)\s*\]\]/giu
const PROPOSAL_RE = /\[\[\s*PROPOZYCJA\s*\]\]/i

/**
 * Wyciąga z odpowiedzi modelu znaczniki tematu, oceny i propozycji dla księgowej.
 * Zwraca tekst bez tych znaczników (znacznik „nie wiem” zostaje – obsługuje go reviewAnswer).
 */
export function parseMiskaMarkers(raw: string): {
  text: string
  topic: MiskaTopic | null
  verdict: LateVerdict | null
  proposal: string | null
} {
  let topic: MiskaTopic | null = null
  let verdict: LateVerdict | null = null
  let text = String(raw ?? '')
  for (const m of text.matchAll(TOPIC_RE)) {
    const t = m[1].toLowerCase().replace('ę', 'e') as MiskaTopic
    if ((MISKA_TOPICS as readonly string[]).includes(t)) topic = t
  }
  for (const m of text.matchAll(VERDICT_RE)) {
    const v = m[1].toLowerCase().replace('ł', 'l')
    if (v === 'zla' || v === 'dobra') verdict = v
  }
  text = text.replace(TOPIC_RE, '').replace(VERDICT_RE, '')
  let proposal: string | null = null
  const p = text.search(PROPOSAL_RE)
  if (p >= 0) {
    const after = text.slice(p).replace(PROPOSAL_RE, '')
    // Znacznik „nie wiem” mógł trafić za propozycję – zostaje w tekście dla reviewAnswer
    const unknownInProposal = after.includes(UNKNOWN_MARKER)
    proposal = after.replaceAll(UNKNOWN_MARKER, '').trim() || null
    text = text.slice(0, p) + (unknownInProposal ? ` ${UNKNOWN_MARKER}` : '')
  }
  return { text: text.trim(), topic, verdict, proposal }
}

/** Dokąd idzie pytanie, na które MiSKa nie znała odpowiedzi. */
export type EscalationTarget = 'accountant' | 'admin' | 'none'

/**
 * Pytanie do księgowej → księgowa firmy (gdy firma ją ma), obsługa programu albo nieznany temat → administracja,
 * pogaduszki i treści nieprzyzwoite → nikt (nie zawracamy nikomu głowy).
 */
export function escalationTarget(
  escalate: boolean,
  topic: MiskaTopic | null,
  hasAccountant: boolean,
): EscalationTarget {
  if (!escalate) return 'none'
  if (topic === 'inne' || topic === 'nieodpowiednie') return 'none'
  if (topic === 'ksiegowa' && hasAccountant) return 'accountant'
  return 'admin'
}

export const FORWARDED_TO_ACCOUNTANT_TEXT =
  'Przekazałam Twoją wiadomość księgowej. Odpowie najszybciej, jak to możliwe – odpowiedź przyjdzie tutaj na WhatsAppie.'

/** Przypomnienie, że MiSKa to AI i wciąż się uczy – co najwyżej raz na tyle dni na numer. */
export const AI_NOTICE_EVERY_DAYS = 7
export const AI_NOTICE_TEXT =
  'Przypominam, że jestem asystentką AI i wciąż się uczę. Jeśli coś w mojej odpowiedzi się nie zgadza, proszę o wyrozumiałość i krótką informację – poprawimy to.'

export function shouldAddAiNotice(lastNoticeAt: string | null | undefined, now = new Date()): boolean {
  if (!lastNoticeAt) return true
  const t = new Date(lastNoticeAt).getTime()
  if (!Number.isFinite(t)) return true
  return now.getTime() - t >= AI_NOTICE_EVERY_DAYS * 86_400_000
}

/** Treść odpowiedzi księgowej dla klienta (WhatsApp, dzwonek). */
export function accountantReplyText(question: string, reply: string): string {
  const q = question.trim().replace(/\s+/g, ' ')
  return `Odpowiedź księgowej na Twoje pytanie:\n„${q.length > 300 ? `${q.slice(0, 300)}…` : q}”\n\n${reply.trim()}`
}

/** Ocena propozycji MiSKi po odpowiedzi księgowej: wysłana bez zmian, poprawiona albo oznaczona jako błędna. */
export function proposalVerdict(
  proposal: string | null | undefined,
  reply: string,
  markedWrong: boolean,
): 'accepted' | 'edited' | 'rejected' | null {
  if (!proposal?.trim()) return null
  if (markedWrong) return 'rejected'
  const norm = (s: string) => s.replace(/\s+/g, ' ').trim()
  return norm(proposal) === norm(reply) ? 'accepted' : 'edited'
}

/** Statystyki nauki MiSKi do panelu superadmina. */
export interface LearningRow {
  flagged: boolean
  flag_reason: string | null
  rating: number | null
  rating_source?: string | null
  escalated_at: string | null
  admin_replied_at: string | null
  forwarded_at?: string | null
  accountant_replied_at?: string | null
  proposal_verdict?: string | null
  topic?: string | null
  reviewed_at?: string | null
}

export function learningStats(rows: LearningRow[]) {
  const unknown = (r: LearningRow) => r.flag_reason === 'unknown' || r.flag_reason === 'no_data'
  const byTopic = Object.fromEntries(MISKA_TOPICS.map(t => [t, rows.filter(r => r.topic === t).length])) as Record<
    MiskaTopic,
    number
  >
  return {
    answered: rows.filter(r => !r.flagged).length,
    unanswered: rows.filter(r => unknown(r) && !r.admin_replied_at && !r.accountant_replied_at && !r.reviewed_at)
      .length,
    forwarded_admin: rows.filter(r => r.escalated_at && !r.forwarded_at).length,
    forwarded_accountant: rows.filter(r => r.forwarded_at).length,
    accountant_replied: rows.filter(r => r.accountant_replied_at).length,
    accountant_open: rows.filter(r => r.forwarded_at && !r.accountant_replied_at).length,
    proposal_accepted: rows.filter(r => r.proposal_verdict === 'accepted').length,
    proposal_edited: rows.filter(r => r.proposal_verdict === 'edited').length,
    proposal_rejected: rows.filter(r => r.proposal_verdict === 'rejected').length,
    late_down: rows.filter(r => r.rating === -1 && r.rating_source === 'whatsapp_late').length,
    by_topic: byTopic,
  }
}
