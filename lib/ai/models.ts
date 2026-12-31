/**
 * Rejestr modeli AI (przegląd architektury F-08): jedno miejsce z nazwami modeli Vercel AI Gateway.
 * Zmiana modelu = zmiana tutaj albo zmiennej w Vercelu (AI_MODEL_FAST / AI_MODEL_SMART / AI_MODEL_EXPERT / AI_MODEL_VISION_OPENAI /
 * AI_MODEL_TRANSCRIBE). Starsze zmienne funkcji (np. SI_MSK_MODEL, WA_TRANSCRIBE_MODEL) nadal mają pierwszeństwo tam,
 * gdzie były. Modele „anthropic/…” z ANTHROPIC_API_KEY idą wprost do API Anthropic (lib/ai/direct.ts). Ceny modeli: lib/si-msk/pricing.ts.
 */
const env = (name: string, fallback: string) => process.env[name]?.trim() || fallback

export const AI_MODELS = {
  /** szybki i tani: klasyfikacja, odczyt prostych dokumentów, krótkie teksty */
  fast: env('AI_MODEL_FAST', 'anthropic/claude-haiku-5.5'),
  /** dokładniejszy: MiSKa w zwykłych rozmowach, umowy, oferty, trudne odczyty */
  smart: env('AI_MODEL_SMART', 'anthropic/claude-sonnet-5.6'),
  /**
   * najmocniejszy: trudne pytania podatkowe i prawne (lib/si-msk/model-router.ts), pisma do urzędów.
   * Opus 5.6 wymaga przechowywania treści do 30 dni po stronie Anthropic (nie działa z ZDR).
   */
  expert: env('AI_MODEL_EXPERT', 'anthropic/claude-opus-5.6'),
  /** Centrum AI: analiza zdjęć i plików modelem OpenAI */
  visionOpenai: env('AI_MODEL_VISION_OPENAI', 'openai/gpt-4o'),
  /** transkrypcja głosówek WhatsApp */
  transcribe: env('AI_MODEL_TRANSCRIBE', 'google/gemini-2.5-flash'),
  /** wektory znaczeniowe (kompendium przepisów, lib/kompendium): 1536 liczb – tyle ma kolumna law_units.embedding */
  embedding: env('AI_MODEL_EMBEDDING', 'openai/text-embedding-3-small'),
} as const
