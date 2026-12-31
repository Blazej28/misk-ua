import { AI_MODELS } from '@/lib/ai/models'
import { SI_MODEL } from './scope'
import { normalizeTaxText, words } from './tax-intent-core'

/**
 * Model dobrany do wagi pytania (decyzja właściciela 29.12.2026): trudne pytania podatkowe i prawne – Opus,
 * zwykłe rozmowy, faktury i obsługa programu – Sonnet, proste zadania w tle – Haiku (AI_MODELS.fast w swoich modułach).
 * Rozpoznanie po słowach, bez dodatkowego wywołania modelu. W razie wątpliwości zostaje Sonnet.
 */

/** Pytanie o przepis albo o skutek podatkowy – samo słowo wystarcza. */
const LAW = words(
  'przepis\\p{L}*',
  'ustaw(?:a|y|e|ą|ie|om|ach)',
  'rozporzadzeni\\p{L}*',
  'art \\d+\\p{L}*',
  'artykul\\p{L}* \\d+\\p{L}*',
  'kodeks\\p{L}*',
  'ksh',
  'podstaw\\p{L}* prawn\\p{L}*',
  'interpretacj\\p{L}*',
  'orzeczeni\\p{L}*',
  'odlicz\\p{L}*',
  'odliczeni\\p{L}*',
  'w koszty',
  'koszt\\p{L}* uzyskania',
  'amortyz\\p{L}*',
  'opodatk\\p{L}*',
  'ryczalt\\p{L}*',
  'liniow\\p{L}*',
  'estonsk\\p{L}*',
  'ulg(?:a|i|e|ę|ą|ach|ami)?',
  'zwolnien\\p{L}* (?:z|podmiotow\\p{L}*|przedmiotow\\p{L}*)',
  'odwrotn\\p{L}* obciazeni\\p{L}*',
  'wdt',
  'wnt',
  'import uslug',
  'pcc',
  'darowizn\\p{L}*',
  'spad(?:ek|ku|kow\\p{L}*)',
  'rezydencj\\p{L}*',
  'czynn\\p{L}* zal\\p{L}*',
  'sankcj\\p{L}*',
  'kontrol\\p{L}* (?:skarbow\\p{L}*|podatkow\\p{L}*|zus|pip)',
  'odwolani\\p{L}*',
  'zbieg\\p{L}* tytul\\p{L}*',
  'maly zus',
  'preferencyjn\\p{L}* (?:zus|skladk\\p{L}*)',
  'dywidend\\p{L}*',
  'przedawni\\p{L}*',
  'optymaliz\\p{L}*',
  'mniej\\p{L}* (?:\\p{L}+ ){0,2}(?:podat|zus|skladk|vat)\\p{L}*',
  '(?:obniz|zmniejsz|zaoszczedz)\\p{L}* (?:\\p{L}+ ){0,2}(?:podat|zus|skladk|vat)\\p{L}*',
)

/** Podatek, składka albo umowa: trudne dopiero razem z pytaniem „czy mogę / co grozi / jak rozliczyć”. */
const TOPIC = words(
  'podat\\p{L}*',
  'vat',
  'pit',
  'cit',
  'zus',
  'skladk\\p{L}*',
  'skarbow\\p{L}*',
  'umow\\p{L}*',
  'wypowiedzeni\\p{L}*',
  'etat\\p{L}*',
  'zatrudni\\p{L}*',
  'leasing\\p{L}*',
  'spolk\\p{L}*',
  'faktur\\p{L}*',
  'fv',
)
const JUDGEMENT = words(
  'czy (?:moge|mozna|mozemy|musze|musimy|trzeba|nalezy|powinien\\p{L}*|powinn\\p{L}*|mam obowiazek|przysluguje|podlega)',
  'co (?:mi )?grozi',
  'jaka kara',
  'jaki\\p{L}* konsekwencj\\p{L}*',
  'jak (?:rozliczyc|zaksiegowac|ujac|opodatkowac|skorygowac)',
  'jaka (?:jest )?(?:stawka|forma)',
  'jaki\\p{L}* (?:stawk\\p{L}*|limit\\p{L}*)',
  'co (?:sie )?(?:bardziej )?oplaca',
  'od kiedy',
  'kiedy (?:powstaje|trzeba|musze|moge)',
  'zgodnie z prawem',
  'legaln\\p{L}*',
)

/** Obsługa programu: gdzie kliknąć i jak coś zrobić na ekranie. */
const APP_HELP = words(
  'gdzie (?:jest|sa|znajd\\p{L}*|znalezc|klikn\\p{L}*|moge (?:znalezc|zobaczyc|wlaczyc))',
  'jak (?:wlaczyc|wylaczyc|wystawic|dodac|wyslac|pobrac|wydrukowac|znalezc|zmienic|ustawic|zaprosic)',
  'w programie',
  'w misk',
  'przycisk\\p{L}*',
  'zakladk\\p{L}*',
  'ekran\\p{L}*',
)

const hard = (text: string) => LAW.test(text) || (TOPIC.test(text) && JUDGEMENT.test(text))

/** Krótkie dopytanie („a przy leasingu?”) należy do poprzedniego pytania. */
const FOLLOW_UP = /^(?:a|i|to|no to|czyli|ale|co z|dlaczego|czemu)(?: |$)/

/** Czy pytanie wymaga Opusa. `earlier` – wcześniejsze pytania tej osoby w rozmowie, od najstarszego. */
export function isHardLawQuestion(question: string, earlier: readonly string[] = []): boolean {
  const text = normalizeTaxText(question)
  if (APP_HELP.test(text)) return false
  if (hard(text)) return true
  const last = earlier[earlier.length - 1]
  if (!last || text.length > 80 || !FOLLOW_UP.test(text)) return false
  const before = normalizeTaxText(last)
  return !APP_HELP.test(before) && hard(before)
}

/** Model na to pytanie; zapas tokenów na myślenie dokłada generateText (lib/ai/private.ts). */
export function miskaModel(question: string, history: readonly { role: string; content: string }[]): string {
  const earlier = history.filter(m => m.role === 'user').map(m => m.content)
  return isHardLawQuestion(question, earlier) ? AI_MODELS.expert : SI_MODEL
}
