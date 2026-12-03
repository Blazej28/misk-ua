import { isInvoiceRequest } from '@/lib/si-msk/invoice-request'
/**
 * AI Intent Matcher Module
 * 
 * Matches customer messages to AI intent patterns from the database.
 * Used by WhatsApp webhook to determine how to respond.
 */

import { createServiceRoleClient } from '@/lib/supabase/server'

// ==================== TYPES ====================

export interface AIIntentPattern {
  id: string
  intent_key: string
  name: string
  description?: string
  keywords: string[]
  example_phrases: string[]
  action_key?: string
  answer_template?: string
  priority: number
  min_confidence: number
  is_active: boolean
  // statystyki (kolumny opcjonalne w ai_intent_patterns)
  usage_count?: number
  avg_confidence?: number
  success_rate?: number
}

export interface IntentMatchResult {
  intentKey: string
  confidence: number
  matchedKeywords: string[]
  matchedPhrases: string[]
  pattern: AIIntentPattern | null
  requiresAccountantApproval: boolean
}

// ==================== CACHE ====================

let cachedPatterns: AIIntentPattern[] | null = null
let cacheTimestamp = 0
const CACHE_TTL = 5 * 60 * 1000 // 5 minutes

// ==================== TEXT NORMALIZATION ====================

/**
 * Normalizes text for comparison - removes Polish diacritics, 
 * converts to lowercase, removes extra spaces
 */
export function normalizeText(text: string): string {
  if (!text) return ''
  return text
    .toLowerCase()
    .trim()
    .replace(/@\w+/g, '') // Remove @mentions
    .replace(/ą/g, 'a')
    .replace(/ć/g, 'c')
    .replace(/ę/g, 'e')
    .replace(/ł/g, 'l')
    .replace(/ń/g, 'n')
    .replace(/ó/g, 'o')
    .replace(/ś/g, 's')
    .replace(/ź/g, 'z')
    .replace(/ż/g, 'z')
    .replace(/[^\w\s]/g, ' ') // Remove punctuation
    .replace(/\s+/g, ' ')
    .trim()
}

// ==================== PATTERN LOADING ====================

/**
 * Fetches active AI intent patterns from database with caching
 */
export async function getAIPatterns(): Promise<AIIntentPattern[]> {
  const now = Date.now()
  
  // Return cached patterns if still valid
  if (cachedPatterns && (now - cacheTimestamp) < CACHE_TTL) {
    return cachedPatterns
  }
  
  const supabase = createServiceRoleClient()
  
  try {
    const { data, error } = await supabase
      .from('ai_intent_patterns')
      .select('id, intent_key, name, description, keywords, example_phrases, action_key, answer_template, priority, min_confidence, is_active')
      .eq('is_active', true)
      .order('priority', { ascending: false })
    
    if (error) {
      console.error('[intent-matcher] Error fetching patterns:', error)
      return cachedPatterns || []
    }
    
    // Parse JSONB fields
    cachedPatterns = (data || []).map(p => ({
      ...p,
      keywords: Array.isArray(p.keywords) ? p.keywords : JSON.parse(p.keywords || '[]'),
      example_phrases: Array.isArray(p.example_phrases) ? p.example_phrases : JSON.parse(p.example_phrases || '[]'),
      min_confidence: p.min_confidence || 50,
    }))
    
    cacheTimestamp = now
    console.log('[intent-matcher] Loaded', cachedPatterns.length, 'patterns from database')
    
    return cachedPatterns
  } catch (err) {
    console.error('[intent-matcher] Exception fetching patterns:', err)
    return cachedPatterns || []
  }
}

/**
 * Clears the pattern cache (call when patterns are updated in admin)
 */
export function clearPatternCache(): void {
  cachedPatterns = null
  cacheTimestamp = 0
}

// ==================== INTENT MATCHING ====================

/**
 * Main function to match a message to an AI intent pattern.
 * 
 * Scoring system:
 * - Exact phrase match: +50 points
 * - Keyword match: +15 points per keyword
 * - Partial keyword match: +10 points
 * - Pattern priority: +priority value
 * 
 * @param messageText - The customer's message
 * @param patterns - Optional patterns array (if not provided, fetches from DB)
 * @returns IntentMatchResult with intent, confidence, and matched data
 */
export async function matchIntentFromPatterns(
  messageText: string,
  patterns?: AIIntentPattern[],
  opts?: { quiet?: boolean }
): Promise<IntentMatchResult> {
  // quiet: bez logowania treści pytań (np. przeliczanie statystyk MiSKI)
  const log = opts?.quiet ? () => {} : (...a: unknown[]) => console.log(...a)
  const normalizedMessage = normalizeText(messageText)
  const originalLower = messageText.toLowerCase().trim()
  
  log('[intent-matcher] Matching message:', normalizedMessage.substring(0, 80))
  
  // Get patterns from DB if not provided
  const activePatterns = patterns || await getAIPatterns()
  
  if (!activePatterns || activePatterns.length === 0) {
    log('[intent-matcher] No active patterns found')
    return createUnknownResult()
  }
  
  let bestMatch: IntentMatchResult | null = null
  let highestScore = 0
  
  for (const pattern of activePatterns) {
    // Skip unknown_intent and greeting for now (handled at the end)
    if (pattern.intent_key === 'unknown_intent') continue
    
    let score = 0
    const matchedKeywords: string[] = []
    const matchedPhrases: string[] = []
    
    // 1. Check exact phrase matches (+50 per match)
    for (const phrase of pattern.example_phrases) {
      const normalizedPhrase = normalizeText(phrase)
      if (normalizedMessage === normalizedPhrase) {
        score += 50
        matchedPhrases.push(phrase)
        log('[intent-matcher] Exact phrase match:', phrase, '+50')
      } else if (normalizedMessage.includes(normalizedPhrase) && normalizedPhrase.length > 3) {
        score += 30
        matchedPhrases.push(phrase)
        log('[intent-matcher] Partial phrase match:', phrase, '+30')
      }
    }
    
    // 2. Check keyword matches
    for (const keyword of pattern.keywords) {
      const normalizedKeyword = normalizeText(keyword)
      
      // Exact keyword match (+15)
      if (normalizedMessage.includes(normalizedKeyword)) {
        score += 15
        matchedKeywords.push(keyword)
        log('[intent-matcher] Keyword match:', keyword, '+15')
      } else {
        // Check for partial word match in multi-word keywords (+10)
        const keywordWords = normalizedKeyword.split(' ')
        if (keywordWords.length > 1) {
          const matchCount = keywordWords.filter(w => normalizedMessage.includes(w) && w.length > 2).length
          if (matchCount >= keywordWords.length / 2) {
            score += 10
            matchedKeywords.push(keyword)
            log('[intent-matcher] Partial keyword match:', keyword, '+10')
          }
        }
      }
    }
    
    // 3. Add priority bonus
    score += pattern.priority
    
    // 4. Check if this is the best match so far
    if (score > highestScore && (matchedKeywords.length > 0 || matchedPhrases.length > 0)) {
      highestScore = score
      
      // Calculate confidence (0-100)
      // Max theoretical score: 50 (phrase) + 15*5 (keywords) + 10 (priority) = 135
      const confidence = Math.min(100, Math.round((score / 100) * 100))
      
      bestMatch = {
        intentKey: pattern.intent_key,
        confidence,
        matchedKeywords,
        matchedPhrases,
        pattern,
        requiresAccountantApproval: isAccountantApprovalRequired(pattern),
      }
    }
  }
  
  // If no match found, check for greeting
  if (!bestMatch || highestScore < 10) {
    const greetingPattern = activePatterns.find(p => p.intent_key === 'greeting')
    if (greetingPattern && isGreetingMessage(normalizedMessage)) {
      return {
        intentKey: 'greeting',
        confidence: 85,
        matchedKeywords: [],
        matchedPhrases: [],
        pattern: greetingPattern,
        requiresAccountantApproval: false,
      }
    }
    
    return createUnknownResult(activePatterns)
  }
  
  log('[intent-matcher] Best match:', bestMatch.intentKey, 'confidence:', bestMatch.confidence)
  
  return bestMatch
}

/**
 * Creates a result for unknown intent
 */
function createUnknownResult(patterns?: AIIntentPattern[]): IntentMatchResult {
  const unknownPattern = patterns?.find(p => p.intent_key === 'unknown_intent') || null
  
  return {
    intentKey: 'unknown_intent',
    confidence: 0,
    matchedKeywords: [],
    matchedPhrases: [],
    pattern: unknownPattern,
    requiresAccountantApproval: true,
  }
}

/**
 * Checks if a message is a simple greeting
 */
function isGreetingMessage(normalizedMessage: string): boolean {
  const greetings = ['czesc', 'dzien dobry', 'witam', 'hej', 'siema', 'hello', 'hi', 'halo', 'dobry']
  
  // Check if message is ONLY a greeting (no other content)
  const words = normalizedMessage.split(' ')
  if (words.length > 5) return false // Too long to be just a greeting
  
  return greetings.some(g => normalizedMessage === g || normalizedMessage.startsWith(g + ' '))
}

/**
 * Checks if an intent requires accountant approval
 */
function isAccountantApprovalRequired(pattern: AIIntentPattern): boolean {
  const approvalRequiredActions = [
    'faq_answer_requires_accountant_approval',
    'escalate_to_accountant',
    'faq_answer_requires_context', // These may need approval based on confidence
  ]
  
  return approvalRequiredActions.includes(pattern.action_key || '')
}

// ==================== ACTION KEY MAPPING ====================

export type ActionKey = 
  | 'get_unpaid_tax_obligations'
  | 'get_missing_documents'
  | 'mark_month_ready_for_accounting'
  | 'faq_answer_requires_context'
  | 'faq_answer_requires_accountant_approval'
  | 'escalate_to_accountant'
  | 'detect_foreign_subscription_document'
  | 'send_greeting'
  | 'send_help'
  | 'handle_document_upload'
  | 'ask_company_selection'
  | 'get_payment_deadlines'

/**
 * Returns the tax type for tax-related intents
 */
export function getTaxTypeFromIntent(intentKey: string): string | null {
  const mapping: Record<string, string | null> = {
    'zus_amount_query': 'ZUS',
    'vat_amount_query': 'VAT',
    'pit_amount_query': 'PIT',
    'cit_amount_query': 'CIT',
    'ppe_ppk_query': 'PPE',
    'pfron_query': 'PFRON',
    'tax_obligations_query': null, // All taxes
  }
  
  return mapping[intentKey] ?? null
}

/**
 * Checks if an intent is tax-related (should never respond with greeting)
 */
export function isTaxRelatedIntent(intentKey: string): boolean {
  const taxIntents = [
    'zus_amount_query',
    'vat_amount_query',
    'pit_amount_query',
    'cit_amount_query',
    'ppe_ppk_query',
    'pfron_query',
    'tax_obligations_query',
    'why_zus_amount',
    'why_tax_amount',
    'payment_deadline',
  ]
  
  return taxIntents.includes(intentKey)
}

// ==================== TEMPLATE RENDERING ====================

/**
 * Renders an answer template with data placeholders
 */
/** Pytanie o dane firmy (przychody, sprzedaż, koszty, faktury, zysk), na które odpowiada MiSKA, a nie wzorce podatkowe. */
export function isBusinessDataQuestion(normalizedMessage: string): boolean {
  return (
    !normalizedMessage.includes('podat') &&
    /przychod|sprzedaz|sprzedal|koszt|wydal|wydatk|faktur|zysk|obrot|dochod|marz|magazyn|towar|remanent|projekt|budow|polis|pojazd|samochod|auto\b|pracownik|zleceniobior|kontrahent|klient|dostawc|naleznosc|zalega|bank|konto|saldo/.test(normalizedMessage)
  )
}

/** Szablon odpowiedzi z niewypełnionymi polami (np. „{tax_list}”) – takiej odpowiedzi nie wysyłamy. */
export function hasUnfilledPlaceholders(text: string): boolean {
  return /\{\{?[a-z_]+\}?\}/i.test(text)
}

export function renderAnswerTemplate(
  template: string,
  data: Record<string, string | number | null | undefined>
): string {
  let result = template
  
  for (const [key, value] of Object.entries(data)) {
    const placeholder = `{{${key}}}`
    result = result.replace(new RegExp(placeholder, 'g'), String(value ?? ''))
  }
  
  // Remove any unmatched placeholders
  result = result.replace(/\{\{[^}]+\}\}/g, '')
  
  return result.trim()
}

// ==================== STATISTICS ====================

/**
 * Records intent match for statistics
 */
export async function recordIntentMatch(
  intentKey: string,
  confidence: number,
  messagePreview: string,
  companyId?: string,
  userId?: string
): Promise<void> {
  const supabase = createServiceRoleClient()
  
  try {
    // Update usage count on the pattern
    await supabase
      .from('ai_intent_patterns')
      .update({ 
        usage_count: supabase.rpc('increment_usage_count'),
        last_used_at: new Date().toISOString(),
        // Update avg_confidence with weighted average
      })
      .eq('intent_key', intentKey)
    
    // Also log to intent_usage_logs if table exists
    await supabase
      .from('intent_usage_logs')
      .insert({
        intent_type: intentKey,
        confidence,
        message_preview: messagePreview.substring(0, 100),
        company_id: companyId,
        user_id: userId,
      }) // błąd (np. brak tabeli) zwraca { error } i go pomijamy
      
  } catch (err) {
    console.error('[intent-matcher] Error recording intent match:', err)
  }
}

// ==================== HARD RULES ====================

// TAX_KEYWORDS that ALWAYS take precedence over other intents
const TAX_KEYWORDS = [
  'zus', 'vat', 'pit', 'cit', 'ppe', 'ppk', 'pfron',
  'podatek', 'podatkow', 'podatki',
  'do zaplaty', 'zaplacic', 'zaleglosci', 'zaleglosc',
  'skladki', 'platnosc', 'platnosci', 'naleznosc', 'naleznosci',
  'ile mam', 'ile do', 'kwota', 'termin platnosci'
]

/**
 * Checks if message contains tax keywords (hard rule)
 */
export function containsTaxKeyword(normalizedMessage: string): boolean {
  return TAX_KEYWORDS.some(kw => normalizedMessage.includes(kw))
}

/**
 * Apply hard rules BEFORE pattern matching
 * These rules ensure tax-related messages NEVER get greeting responses
 */
export function applyHardRules(normalizedMessage: string): string | null {
  // Prośba o wystawienie faktury („Stawka VAT 23%”) to nie pytanie o podatek – obsługuje ją MiSKA
  if (isInvoiceRequest(normalizedMessage)) return null

  // Skróty podatków jako osobne słowa („kapitał” to nie PIT, „Citroen” to nie CIT)
  const code = (c: string) => new RegExp(`(^|[^a-z])${c}([^a-z]|u|y|$)`).test(normalizedMessage)

  // ZUS - highest priority
  if (code('zus')) return 'zus_amount_query'
  if (code('vat')) return 'vat_amount_query'
  if (code('pit')) return 'pit_amount_query'
  if (code('cit')) return 'cit_amount_query'
  if (code('ppe') || code('ppk')) return 'ppe_ppk_query'
  if (code('pfron')) return 'pfron_query'

  // Pytania o dane firmy (przychody, sprzedaż, koszty, faktury, magazyn, projekty…) liczy MiSKA,
  // więc ogólne „ile mam / co mam” nie może ich zamieniać w pytanie o zaległe podatki.
  if (isBusinessDataQuestion(normalizedMessage)) {
    return null
  }

  // Ogólne pytanie o podatki – tylko gdy w treści jest słowo o podatkach lub ich płaceniu.
  // Samo „ile mam”, „suma” czy „co do” już nie wystarcza („Ile mam pozycji w magazynie”).
  const taxWords = ['podat', 'do zaplaty', 'zaplacic', 'zaleglosci', 'zaleglosc', 'skladk', 'urzad skarb']
  if (taxWords.some(p => normalizedMessage.includes(p))) {
    return 'tax_obligations_query'
  }

  return null // No hard rule matched
}
