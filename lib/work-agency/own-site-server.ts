import type { LookupFunction } from 'node:net'
import { fetchPublic, TOO_LARGE_CODE, type PublicResponse } from '@/lib/security/public-fetch'
import { PRIVATE_ADDRESS_CODE } from '@/lib/security/public-address'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { ofAgency, type Agency } from './scope'
import { hasVerifyMeta, hostKey, pagePath, VERIFY_FILE, type OwnPage } from './own-site'

/** Pobieranie własnej strony agencji (tylko serwer). Adresy wewnętrzne odrzuca fetchPublic przy każdym połączeniu. */

const HEADERS = {
  'user-agent': 'Mozilla/5.0 (compatible; MiSK; +https://pl.misk.work)',
  'accept-language': 'pl,en;q=0.5',
}
const MAX_CSS = 8
type Opts = { lookup?: LookupFunction }
class PageError extends Error {}

/** GET z przekierowaniami, ale tylko w obrębie tej samej strony (z www i bez, http i https). */
async function get(url: string, maxBytes: number, o: Opts, sameHost = true): Promise<PublicResponse & { url: string }> {
  const host = hostKey(new URL(url).hostname)
  let at = url
  for (let i = 0; i < 5; i++) {
    const r = await fetchPublic(at, { timeoutMs: 8000, maxBytes, headers: HEADERS, lookup: o.lookup })
    if (r.status < 300 || r.status >= 400 || !r.headers.location) return { ...r, url: at }
    const next = new URL(r.headers.location, at)
    if (!/^https?:$/.test(next.protocol) || next.port !== new URL(url).port)
      throw new PageError('Strona przekierowuje pod niedozwolony adres.')
    if (sameHost && hostKey(next.hostname) !== host)
      throw new PageError(`Strona przekierowuje na ${next.hostname}. Wpisz ten adres.`)
    at = next.href
  }
  throw new PageError('Strona przekierowuje w kółko.')
}

function problem(e: unknown): string {
  if (e instanceof PageError) return e.message
  const code = (e as NodeJS.ErrnoException).code
  if (code === TOO_LARGE_CODE) return 'Strona jest za duża, żeby ją pobrać.'
  if (code === PRIVATE_ADDRESS_CODE || code === 'ENOTFOUND' || code === 'EAI_AGAIN')
    return 'Nie ma strony pod tym adresem. Sprawdź, czy jest dobrze wpisany.'
  if (/CERT|SSL|TLS|SELF_SIGNED/.test(code ?? ''))
    return 'Strona ma błąd certyfikatu (https). Przekaż to informatykowi.'
  return 'Strona nie odpowiada. Spróbuj ponownie za chwilę.'
}

function decode(bytes: Uint8Array, type: string | undefined): string {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 2048))
  const label = /charset=["']?([\w-]+)/i.exec(type ?? '')?.[1] ?? /<meta[^>]+charset=["']?([\w-]+)/i.exec(head)?.[1]
  try {
    return new TextDecoder(label ?? 'utf-8').decode(bytes)
  } catch {
    return new TextDecoder().decode(bytes)
  }
}

async function html(url: string, o: Opts): Promise<{ url: string; html: string }> {
  const r = await get(url, 3_000_000, o)
  if (r.status === 404) throw new PageError('Nie ma takiej podstrony.')
  if (r.status < 200 || r.status >= 300)
    throw new PageError(
      `Strona nie pozwala się pobrać (kod ${r.status}). Informatyk może odblokować dostęp dla „MiSK”.`,
    )
  if (!/html/i.test(r.headers['content-type'] ?? 'text/html')) throw new PageError('Pod tym adresem nie ma strony.')
  return { url: r.url, html: decode(r.bytes, r.headers['content-type']) }
}

/** Czy na stronie jest kod: w pliku misk-agencja.txt albo w nagłówku strony głównej. */
export async function checkOwnSite(
  origin: string,
  code: string,
  o: Opts = {},
): Promise<{ ok: true } | { error: string }> {
  const [file, page] = await Promise.allSettled([get(`${origin}/${VERIFY_FILE}`, 100_000, o), html(`${origin}/`, o)])
  if (
    file.status === 'fulfilled' &&
    file.value.status === 200 &&
    new TextDecoder()
      .decode(file.value.bytes)
      .replace(/^\uFEFF/, '')
      .trim() === code
  )
    return { ok: true }
  if (page.status === 'fulfilled' && hasVerifyMeta(page.value.html, code)) return { ok: true }
  if (file.status === 'rejected' && page.status === 'rejected') return { error: problem(page.reason) }
  return { error: 'Nie widzimy jeszcze kodu na stronie. Po wgraniu pliku albo wpisu spróbuj ponownie za kilka minut.' }
}

const attr = (tag: string, name: string) => {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag)
  return (m?.[1] ?? m?.[2] ?? m?.[3] ?? '').replace(/&amp;/g, '&')
}

/** Podstrona razem z arkuszami stylów, żeby podgląd wyglądał jak strona. */
export async function fetchOwnPage(origin: string, path: string, o: Opts = {}): Promise<OwnPage | { error: string }> {
  try {
    const page = await html(origin + pagePath(path), o)
    const sheets = (page.html.match(/<link\b[^>]{0,2000}>/gi) ?? [])
      .filter(t => /\bstylesheet\b/i.test(attr(t, 'rel')) && !/^print$/i.test(attr(t, 'media')))
      .flatMap(t => {
        try {
          const u = new URL(attr(t, 'href'), page.url)
          return /^https?:$/.test(u.protocol) && !u.port && attr(t, 'href') ? [u.href] : []
        } catch {
          return []
        }
      })
      .slice(0, MAX_CSS)
    const css = await Promise.all(
      sheets.map(async href => {
        try {
          const r = await get(href, 600_000, o, false)
          if (r.status !== 200) return ''
          return decode(r.bytes, r.headers['content-type']).replace(
            /url\(\s*(["']?)(?!data:|#)([^"')]+)\1\s*\)/gi,
            (all, _q, ref) => {
              try {
                return `url("${new URL(ref, r.url).href}")`
              } catch {
                return all
              }
            },
          )
        } catch {
          return ''
        }
      }),
    )
    return { ...page, css: css.filter(Boolean) }
  } catch (e) {
    return { error: problem(e) }
  }
}

const row = async (companyId: string, agency: Agency) => {
  const { data, error } = await ofAgency(
    createServiceRoleClient()
      .from('agency_sites')
      .select('own_url, own_code, own_verified_at')
      .eq('company_id', companyId),
    agency,
  ).maybeSingle()
  if (error) throw new Error(error.message)
  return data as { own_url: string | null; own_code: string; own_verified_at: string | null } | null
}

export async function verifyOwnSite(companyId: string, agency: Agency): Promise<{ ok: true } | { error: string }> {
  const s = await row(companyId, agency)
  if (!s?.own_url) return { error: 'Najpierw zapisz adres swojej strony.' }
  const r = await checkOwnSite(new URL(s.own_url).origin, s.own_code)
  if ('error' in r) return r
  // Warunek na adres: gdy ktoś zmienił go w trakcie sprawdzania, potwierdzenie nie przechodzi na nowy
  const { data, error } = await ofAgency(
    createServiceRoleClient()
      .from('agency_sites')
      .update({ own_verified_at: new Date().toISOString() })
      .eq('company_id', companyId),
    agency,
  )
    .eq('own_url', s.own_url)
    .select('company_id')
  if (error) return { error: error.message }
  return data?.length ? { ok: true } : { error: 'Adres strony zmienił się. Sprawdź jeszcze raz.' }
}

export async function loadOwnPage(
  companyId: string,
  agency: Agency,
  path: string,
): Promise<OwnPage | { error: string }> {
  const s = await row(companyId, agency)
  if (!s?.own_url || !s.own_verified_at) return { error: 'Najpierw potwierdź, że to Twoja strona.' }
  return fetchOwnPage(new URL(s.own_url).origin, path)
}
