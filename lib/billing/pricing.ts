/** Pozycje i cennik aplikacji – bez kodu serwerowego, więc do użycia także w komponentach klienta. */

export const USAGE_ITEMS = [
  'subscription',
  'sales_invoices',
  'ksef_invoices',
  'cost_invoices',
  'whatsapp_in',
  'whatsapp_out',
  'whatsapp_notification',
  'whatsapp_marketing',
  'ai_tokens',
  'storage_gb',
] as const
export type UsageItem = (typeof USAGE_ITEMS)[number]

export const USAGE_LABEL: Record<UsageItem, string> = {
  subscription: 'Abonament aplikacji',
  sales_invoices: 'Wystawienie faktury sprzedaży',
  ksef_invoices: 'Pobranie faktury z KSeF',
  cost_invoices: 'Faktura kosztowa z OCR',
  whatsapp_in: 'WhatsApp – wiadomość odebrana',
  whatsapp_out: 'WhatsApp – wiadomość wysłana w rozmowie',
  whatsapp_notification: 'WhatsApp – powiadomienie',
  whatsapp_marketing: 'WhatsApp – wiadomość marketingowa',
  ai_tokens: 'Tokeny AI',
  storage_gb: 'Przechowywanie dokumentów',
}

export const USAGE_UNIT: Record<UsageItem, string> = {
  subscription: 'mies.',
  sales_invoices: 'szt.',
  ksef_invoices: 'szt.',
  cost_invoices: 'szt.',
  whatsapp_in: 'szt.',
  whatsapp_out: 'szt.',
  whatsapp_notification: 'szt.',
  whatsapp_marketing: 'szt.',
  ai_tokens: 'tys. tokenów',
  storage_gb: 'GB',
}

export interface UsagePricing {
  subscription_price: number
  sales_invoice_price: number
  ksef_invoice_price: number
  cost_invoice_price: number
  whatsapp_in_price: number
  whatsapp_out_price: number
  whatsapp_notification_price: number
  whatsapp_marketing_price: number
  ai_1k_tokens_price: number
  storage_gb_price: number
}

export const EMPTY_PRICING: UsagePricing = {
  subscription_price: 0,
  sales_invoice_price: 0,
  ksef_invoice_price: 0,
  cost_invoice_price: 0,
  whatsapp_in_price: 0,
  whatsapp_out_price: 0,
  whatsapp_notification_price: 0,
  whatsapp_marketing_price: 0,
  ai_1k_tokens_price: 0,
  storage_gb_price: 0,
}

/** Docelowy cennik aplikacji (netto, listopad 2026). Wpisany do bazy migracją 091; tu jako podpowiedź „Przywróć domyślne”. */
export const DEFAULT_PRICING: UsagePricing = {
  subscription_price: 49,
  sales_invoice_price: 0.5,
  ksef_invoice_price: 0.2,
  cost_invoice_price: 0.8,
  whatsapp_in_price: 0.05,
  whatsapp_out_price: 0.05,
  whatsapp_notification_price: 0.15,
  whatsapp_marketing_price: 0.3,
  ai_1k_tokens_price: 0.03,
  storage_gb_price: 2,
}

export const PRICE_KEY: Record<UsageItem, keyof UsagePricing> = {
  subscription: 'subscription_price',
  sales_invoices: 'sales_invoice_price',
  ksef_invoices: 'ksef_invoice_price',
  cost_invoices: 'cost_invoice_price',
  whatsapp_in: 'whatsapp_in_price',
  whatsapp_out: 'whatsapp_out_price',
  whatsapp_notification: 'whatsapp_notification_price',
  whatsapp_marketing: 'whatsapp_marketing_price',
  ai_tokens: 'ai_1k_tokens_price',
  storage_gb: 'storage_gb_price',
}

/** Kategoria płatnej wiadomości WhatsApp (szablon Meta) zapisywana w raw_payload.wa_category. */
export type WhatsAppCategory = 'utility' | 'marketing'
