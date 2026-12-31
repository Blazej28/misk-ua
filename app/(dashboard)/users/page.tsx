import { redirect } from 'next/navigation'

/** Dawne „Użytkownicy i uprawnienia”: ten sam ekran co „Dostępy firmy”. Stare linki (powiadomienia, zakładki) działają dalej. */
export default async function UsersPage({ searchParams }: { searchParams: Promise<{ tab?: string | string[] }> }) {
  const { tab } = await searchParams
  redirect(typeof tab === 'string' ? `/client/my-accountants?tab=${encodeURIComponent(tab)}` : '/client/my-accountants')
}
