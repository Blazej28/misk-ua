import { redirect } from 'next/navigation'

// Stara strona „Kody referencyjne księgowych” usunięta – link biura jest w „Mój link”.
export default function AccountantReferralCodesRedirect() {
  redirect('/my-link')
}
