import { createServiceRoleClient } from '@/lib/supabase/server'
import { defaultCompanyLines, signatureHtml, signatureLogoUrl, signatureText, type EmailSignature } from './signature'

/** Które z osób należą do firmy (company_users) – stopka tylko dla członków firmy. */
export async function companyMemberIds(companyId: string, userIds: string[]): Promise<Set<string>> {
  const ids = [...new Set(userIds.filter(Boolean))]
  if (!ids.length) return new Set()
  const { data } = await createServiceRoleClient()
    .from('company_users')
    .select('user_id')
    .eq('company_id', companyId)
    .in('user_id', ids)
  return new Set((data ?? []).map(r => String(r.user_id)))
}

/** Stopka osoby w firmie gotowa do maila (null = brak stopki albo wyłączona albo brak tabeli albo osoba spoza firmy). */
export async function loadEmailSignature(
  companyId: string,
  userId: string,
): Promise<{ html: string; text: string } | null> {
  const supabase = createServiceRoleClient()
  if (!(await companyMemberIds(companyId, [userId])).has(userId)) return null
  // Brak stopki = tworzymy domyślną (wizytówka z danymi osoby i firmy), żeby każdy miał ją od razu
  await ensureDefaultSignatures(companyId, [userId])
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
    const { data: s } = await supabase
      .from('invoice_settings')
      .select('logo_data')
      .eq('company_id', companyId)
      .maybeSingle()
    hasLogo = !!s?.logo_data
  }
  const logoUrl = hasLogo ? signatureLogoUrl(String(data.logo_token), data.updated_at as string | null) : null
  return { html: signatureHtml(sig, logoUrl), text: signatureText(sig) }
}

/**
 * Domyślne stopki („wizytówka”): dla osób bez zapisanej stopki w firmie tworzy wiersz z imieniem, telefonem z profilu,
 * danymi firmy (kod i miasto, ulica, NIP, KRS – zwykłymi literami) i logo firmy z Ustawień faktur.
 * Nigdy nie nadpisuje istniejących stopek. userIds pominięte = wszystkie osoby z firmy.
 */
export async function ensureDefaultSignatures(companyId: string, userIds?: string[]): Promise<void> {
  const supabase = createServiceRoleClient()
  let ids = userIds
  if (!ids) {
    const { data } = await supabase.from('company_users').select('user_id').eq('company_id', companyId)
    ids = [...new Set((data ?? []).map(r => String(r.user_id)))]
  } else {
    // Tylko osoby z tej firmy – imię i telefon osoby spoza firmy nie trafiają do jej stopek
    const members = await companyMemberIds(companyId, ids)
    ids = ids.filter(id => members.has(id))
  }
  if (!ids.length) return
  const { data: existing, error } = await supabase
    .from('email_signatures')
    .select('user_id')
    .eq('company_id', companyId)
    .in('user_id', ids)
  if (error) return // brak tabeli (SQL 115) – bez stopek
  const have = new Set((existing ?? []).map(r => String(r.user_id)))
  const missing = ids.filter(id => !have.has(id))
  if (!missing.length) return
  const [{ data: users }, { data: company }] = await Promise.all([
    supabase.from('users').select('id, name, email, phone').in('id', missing),
    supabase
      .from('companies')
      .select('name, street, address, postal_code, city, nip, krs')
      .eq('id', companyId)
      .maybeSingle(),
  ])
  const lines = defaultCompanyLines(company ?? {})
  const rows = (users ?? []).map(u => ({
    company_id: companyId,
    user_id: String(u.id),
    enabled: true,
    full_name: String(u.name || u.email || '').trim(),
    phone: String(u.phone ?? '').trim(),
    company_lines: lines,
    show_logo: true,
    theme: 'dark',
    updated_by: 'auto',
  }))
  if (rows.length)
    await supabase.from('email_signatures').upsert(rows, { onConflict: 'company_id,user_id', ignoreDuplicates: true })
}
