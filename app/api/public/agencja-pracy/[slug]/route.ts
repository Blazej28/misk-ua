import { after, NextRequest, NextResponse } from 'next/server'
import { ipRateLimited, keyRateLimited } from '@/lib/security/ip-rate-limit'
import { parseSubmission, SUBMIT_ERRORS } from '@/lib/work-agency/site'
import { embedConfig } from '@/lib/work-agency/embed'
import {
  keyMatches,
  markEmbedSeen,
  notifySubmission,
  publicSite,
  saveSubmission,
  siteController,
  siteCountries,
} from '@/lib/work-agency/site-server'
import { hostKey, ownEdits } from '@/lib/work-agency/own-site'
import { isSiteLang, SITE_TEXTS } from '@/lib/work-agency/site-texts'

export const dynamic = 'force-dynamic'

const HOUR = 60 * 60 * 1000
// Fragment na stronie agencji (public/agencja.js) czyta i wysyła z innej domeny; trasa nie używa sesji ani ciasteczek
const CORS = { 'Access-Control-Allow-Origin': '*' }
const err = (status: number, error: string, code?: string) =>
  NextResponse.json(
    { error, ...(code ? { code } : {}) },
    { status, headers: { 'Cache-Control': 'no-store', ...CORS } },
  )

/** Włączony fragment do wklejenia albo żądanie z serwera własnej strony agencji (nagłówek x-misk-key). */
async function open(request: NextRequest, slug: string) {
  const p = await publicSite(slug)
  if (!p) return null
  const byKey = keyMatches(p.site, request.headers.get('x-misk-key'))
  return byKey || p.site.embed ? { p, byKey } : null
}

/** GET — dane kontaktowe i widoczne ogłoszenia (dla strony agencji poza MiSK); ?wstawka=1&lang= dokłada układ i teksty. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const r = await open(request, (await params).slug)
  if (!r) return err(404, 'Nie znaleziono strony.')
  const { site, jobs, kraz_number, company } = r.p
  const q = request.nextUrl.searchParams
  const widget = q.get('wstawka') === '1'
  const l = q.get('lang')
  const lang = isSiteLang(l) ? l : 'pl'
  if (widget)
    after(() =>
      markEmbedSeen(r.p, request.headers.get('origin'), request.nextUrl.host).catch(e =>
        console.error('[agencja] fragment:', (e as Error).message),
      ),
    )
  return NextResponse.json(
    {
      name: site.name,
      company,
      headline: site.headline,
      about: site.about,
      phone: site.phone,
      whatsapp: site.whatsapp,
      email: site.email,
      address: site.address,
      hours: site.hours,
      kraz_number,
      jobs,
      ...(widget
        ? {
            widget: {
              color: site.color,
              config: embedConfig(site.embed_config),
              texts: SITE_TEXTS[lang],
              countries: siteCountries(lang),
              controller: siteController(r.p),
              // Zmienione teksty działają tylko na potwierdzonej stronie agencji
              ...(site.own_url && site.own_verified_at
                ? { host: hostKey(new URL(site.own_url).hostname), edits: ownEdits(site.own_edits) }
                : {}),
            },
          }
        : {}),
    },
    { headers: { 'Cache-Control': r.byKey || widget ? 'no-store' : 'public, max-age=60', ...CORS } },
  )
}

/** POST — zgłoszenie kandydata ({kind:'candidate'}) albo firmy ({kind:'company'}). */
export async function POST(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const r = await open(request, (await params).slug)
  if (!r) return err(404, 'Nie znaleziono strony.')
  const s = parseSubmission(((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>)
  if ('spam' in s) return NextResponse.json({ ok: true }, { headers: CORS })
  if ('error' in s) return err(400, SUBMIT_ERRORS[s.error] ?? 'Sprawdź formularz.', s.error)
  // Własna strona agencji wysyła z jednego serwera, więc zamiast adresu liczy się agencja
  const id = r.p.company_id
  const limited =
    (!r.byKey && (await ipRateLimited(`agency-site:${id}`, request.headers, 5, HOUR))) ||
    (await keyRateLimited('agency-site-day', id, 300, 24 * HOUR))
  if (limited) return err(429, 'Za dużo zgłoszeń. Spróbuj później albo zadzwoń.', 'limit')
  const saved = await saveSubmission(r.p, s)
  if ('error' in saved) {
    console.error('[agencja] zgłoszenie:', saved.error)
    return err(500, 'Nie udało się wysłać zgłoszenia. Spróbuj ponownie albo zadzwoń.', 'save')
  }
  after(() => notifySubmission(r.p, s).catch(e => console.error('[agencja] powiadomienie:', (e as Error).message)))
  return NextResponse.json({ ok: true }, { status: 201, headers: CORS })
}
