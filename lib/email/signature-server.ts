import { createServiceRoleClient } from '@/lib/supabase/server'
import { signatureHtml, signatureLogoUrl, signatureText, type EmailSignature } from './signature'

/** Stopka osoby w firmie gotowa do maila (null = brak stopki albo wyłączona albo brak tabeli). */
export async function loadEmailSignature(companyId: string, userId: string): Promise<{ html: string; text: string } | null> {
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('email_signatures')
    .select('enabled, full_name, phone, company_lines, show_logo, theme, logo_token, logo_data, updated_at')
    .eq('company_id', companyId)
    .eq('user_id', userId)
    .maybeSingle()
  if (error || !data || !data.enabled) return null
  const sig: EmailSignature = {
    enabled: true,
    full_name: String(data.full_name ?? ''),
    phone: String(data.phone ?? ''),
    company_lines: String(data.company_lines ?? ''),
    show_logo: data.show_logo !== false,
    theme: data.theme === 'light' ? 'light' : 'dark',
  }
  let hasLogo = !!data.logo_data
  if (!hasLogo && sig.show_logo) {
    const { data: s } = await supabase.from('invoice_settings').select('logo_data').eq('company_id', companyId).maybeSingle()
    hasLogo = !!s?.logo_data
  }
  const logoUrl = hasLogo ? signatureLogoUrl(String(data.logo_token), data.updated_at as string | null) : null
  return { html: signatureHtml(sig, logoUrl), text: signatureText(sig) }
}
