import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getSessionUser } from '@/lib/session'
import { isAccountantAccount } from '@/lib/auth/landing'
import { attachableCompanies, referrerInfo } from '@/lib/referral-program/welcome'
import { normalizeCode } from '@/lib/referral-program/core'
import { AttachCompanyButton } from './attach-company-button'
import { COMPANY } from '@/lib/company/info'

/**
 * Strona powitalna linku polecającego: /p/KOD zapamiętuje kod i prowadzi tutaj.
 * Link biura/księgowej: wybór „klient tego biura” / „mam swoją księgową” / „jestem biurem”;
 * zalogowany Właściciel może od razu przypiąć do biura swoją firmę (lib/referral-program/welcome.ts).
 */
export const metadata: Metadata = {
  title: 'Zaproszenie do MiSK – Moja Interaktywna Super Księgowa',
  description: 'Mniej gonienia klientów, więcej czasu. Załóż konto w MiSK z polecenia.',
  robots: { index: false },
}

export const dynamic = 'force-dynamic'

const card =
  'block rounded-xl border border-zinc-200 bg-white p-4 text-left shadow-sm transition hover:border-emerald-500 hover:shadow'

export default async function ReferralWelcomePage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>
  searchParams: Promise<{ wa?: string }>
}) {
  const { code: raw } = await params
  const { wa } = await searchParams
  const code = normalizeCode(raw)
  const info = code ? await referrerInfo(code).catch(() => null) : null
  if (!info) redirect('/register')

  const waPart = wa && /^[A-Za-z0-9_-]{40,400}$/.test(wa) ? `&wa=${wa}` : ''
  const reg = (extra: string) => `/register?pol=${info.code}${extra}${waPart}`
  const office = info.officeName && info.officeName !== info.name ? info.officeName : null
  const who = office ? `${info.name} (${office})` : info.name
  const user = await getSessionUser().catch(() => null)
  // Gość z linku osoby albo firmy (nie biura): przez /p/KOD (zapamiętuje kod) na stronę główną – najpierw kim
  // jesteśmy i co robi program, konto później. Link biura i link z WhatsAppa MiSKi zostają tutaj.
  if (!user && !info.isOffice && !waPart) redirect(`/p/${info.code}`)
  const companies =
    user && info.isOffice && !isAccountantAccount(user.role) && user.id !== info.userId
      ? await attachableCompanies(user.id, info.userId).catch(() => [])
      : []

  return (
    <main className="min-h-screen bg-gradient-to-b from-emerald-50 to-white text-zinc-900">
      <div className="mx-auto max-w-2xl space-y-8 px-5 py-10 sm:py-14">
        <header className="space-y-3 text-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icons/misk-a-192.png" alt="MiSK" width={72} height={72} className="mx-auto rounded-2xl" />
          <p className="text-sm font-medium text-emerald-700">MiSK – Moja Interaktywna Super Księgowa</p>
          {/* Zwykłe polecenie (nie biuro): najpierw program, polecający tylko jako dopisek – nieznane nazwisko
              w nagłówku z samym „Załóż konto” wyglądało na wyłudzanie danych (reklama na Facebooku, 18.12.2026) */}
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
            {info.isOffice ? `${who} zaprasza Cię do MiSK` : 'Mniej gonienia klientów'}
          </h1>
          {!info.isOffice && (
            <p className="text-sm text-zinc-500">
              Link polecający od: <span className="font-medium text-zinc-700">{who}</span>
            </p>
          )}
          <p className="text-zinc-600">
            {info.isOffice
              ? 'Dokumenty, faktury, KSeF, wyciągi i wiadomości do księgowej w jednym miejscu. Mniej gonienia klientów, więcej czasu.'
              : 'Faktury, KSeF, wyciągi i dokumenty dla księgowej w jednym miejscu. Mniej gonienia klientów.'}
          </p>
        </header>

        {user ? (
          <section className="space-y-4">
            <p className="text-center text-sm text-zinc-600">
              Jesteś zalogowany(-a) jako <strong>{user.name || user.email}</strong>.
            </p>
            {companies.length > 0 && (
              <div className="space-y-3">
                <h2 className="text-lg font-semibold">Chcesz zostać klientem {office ?? info.name}?</h2>
                <p className="text-sm text-zinc-600">
                  Przypnij firmę, a {info.name} zostanie jej główną księgową: zobaczy dokumenty firmy i od razu
                  napiszesz do niej w „Wiadomościach”. Księgową możesz później zmienić w „Użytkownicy firmy”.
                </p>
                <ul className="space-y-2">
                  {companies.map(c => (
                    <li key={c.id} className="flex items-center justify-between gap-3 rounded-xl border bg-white p-3">
                      <span className="font-medium">{c.name}</span>
                      <AttachCompanyButton code={info.code} companyId={c.id} attached={c.attached} />
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div className="text-center">
              <Link href="/" className="font-medium text-emerald-700 underline underline-offset-2">
                Przejdź do swojego panelu
              </Link>
            </div>
          </section>
        ) : info.isOffice ? (
          <section className="space-y-3">
            <h2 className="text-center text-lg font-semibold">Kim jesteś?</h2>
            <Link href={reg('&klient=1')} className={card + ' border-emerald-300 bg-emerald-50/60'}>
              <span className="block font-semibold">Chcę być klientem {office ?? 'tego biura'}</span>
              <span className="mt-1 block text-sm text-zinc-600">
                Zakładasz konto firmy, a {info.name} od razu zostaje Twoją główną księgową. Dokumenty wysyłasz w MiSK, a
                do księgowej piszesz w „Wiadomościach”, kiedy Ci wygodnie.
              </span>
            </Link>
            <Link href={reg('&klient=0')} className={card}>
              <span className="block font-semibold">Prowadzę firmę i mam już swoją księgową</span>
              <span className="mt-1 block text-sm text-zinc-600">
                Zakładasz konto firmy bez przypinania do biura. Swoją księgową zaprosisz później w „Użytkownicy firmy”.
              </span>
            </Link>
            <Link href={reg('&typ=biuro')} className={card}>
              <span className="block font-semibold">Jestem księgową / prowadzę biuro rachunkowe</span>
              <span className="mt-1 block text-sm text-zinc-600">
                Zakładasz własny panel biura dla swoich klientów.
              </span>
            </Link>
            <p className="pt-2 text-center text-sm text-zinc-600">
              Masz już konto?{' '}
              <Link
                href={`/login?next=${encodeURIComponent(`/polecenie/${info.code}`)}`}
                className="font-medium text-emerald-700 underline underline-offset-2"
              >
                Zaloguj się
              </Link>{' '}
              i przypnij swoją firmę do biura.
            </p>
          </section>
        ) : (
          <section className="space-y-5 text-center">
            <ul className="mx-auto max-w-md space-y-2 text-left text-sm text-zinc-700">
              <li>✓ Faktury sprzedaży i zakupowe z KSeF w jednym miejscu</li>
              <li>✓ Dokumenty i wyciągi dla księgowej bez wysyłania maili</li>
              <li>✓ Podatki, ZUS i terminy widoczne od razu na telefonie</li>
              <li>✓ MiSKa – asystentka AI, która odpowiada na pytania o firmę</li>
            </ul>
            <p className="text-sm font-medium text-emerald-800">
              14 dni na sprawdzenie za darmo – w tym czasie możesz zrezygnować.
            </p>
            <Link
              href={reg('')}
              className="inline-block rounded-lg bg-emerald-700 px-5 py-3 font-medium text-white hover:bg-emerald-800"
            >
              Załóż konto
            </Link>
            <p className="text-sm text-zinc-600">
              Masz już konto?{' '}
              <Link href="/login" className="font-medium text-emerald-700 underline underline-offset-2">
                Zaloguj się
              </Link>
            </p>
            <p className="text-sm">
              <Link href="/funktsii/dlia-firm" className="font-medium text-emerald-700 underline underline-offset-2">
                Zobacz, co potrafi MiSK
              </Link>
            </p>
          </section>
        )}
        <footer className="space-y-1 border-t border-zinc-200 pt-4 text-center text-xs text-zinc-500">
          <p>
            MiSK prowadzi {COMPANY.name}
            {COMPANY.nip ? `, NIP ${COMPANY.nip}` : ''}
            {COMPANY.address ? `, ${COMPANY.address}` : ''}.
          </p>
          <p>
            {info.isOffice ? '' : 'Dane podajesz tylko MiSK, polecający nie widzi Twoich dokumentów. '}
            <Link href="/polityka-prywatnosci" className="underline underline-offset-2">
              Polityka prywatności
            </Link>{' '}
            ·{' '}
            <a href={COMPANY.emailHref} className="underline underline-offset-2">
              {COMPANY.email}
            </a>
          </p>
        </footer>
      </div>
    </main>
  )
}
