import { createServiceRoleClient } from '@/lib/supabase/server'
import type { JpkKrSettings } from './jpk-kr-pd'

/** Kod US i adres siedziby w układzie JPK / e-Sprawozdania (tabela gl_jpk_settings, uzupełniane z danych firmy). */
export const JPK_SETTING_KEYS = [
  'tax_office_code',
  'voivodeship',
  'county',
  'commune',
  'street',
  'house_no',
  'flat_no',
  'city',
  'postal_code',
] as const

export async function loadJpkSettings(companyId: string, year: number) {
  const supabase = createServiceRoleClient()
  const [{ data: saved, error }, { data: company }, { data: pit }, { data: cit }] = await Promise.all([
    supabase.from('gl_jpk_settings').select('*').eq('company_id', companyId).maybeSingle(),
    supabase
      .from('companies')
      .select('name, nip, regon, krs, legal_form, street, city, postal_code, voivodeship')
      .eq('id', companyId)
      .maybeSingle(),
    supabase
      .from('pit_settings')
      .select('tax_office_code')
      .eq('company_id', companyId)
      .order('year', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase.from('cit_settings').select('estonian').eq('company_id', companyId).eq('year', year).maybeSingle(),
  ])
  const ready = !error
  // ulica z numerem w jednym polu („Prosta 1/2”) → ulica, dom, lokal
  const m = String(company?.street ?? '').match(/^(.*?)\s+(\d+[A-Za-z]?)(?:\s*\/\s*(\w+))?$/)
  const prefill: JpkKrSettings = {
    tax_office_code: pit?.tax_office_code ?? '',
    voivodeship: company?.voivodeship ?? '',
    county: '',
    commune: '',
    street: m ? m[1].replace(/^ul\.?\s*/i, '') : (company?.street ?? ''),
    house_no: m?.[2] ?? '',
    flat_no: m?.[3] ?? '',
    city: company?.city ?? '',
    postal_code: company?.postal_code ?? '',
  }
  const settings = { ...prefill } as JpkKrSettings
  if (saved)
    for (const k of JPK_SETTING_KEYS) if (saved[k]) (settings as unknown as Record<string, string>)[k] = saved[k]
  return {
    ready,
    saved: !!saved,
    settings,
    subject: {
      nip: company?.nip ?? '',
      name: company?.name ?? '',
      regon: company?.regon ?? null,
      estonian: !!cit?.estonian,
      krs: company?.krs ?? null,
      legalForm: company?.legal_form ?? null,
    },
  }
}
