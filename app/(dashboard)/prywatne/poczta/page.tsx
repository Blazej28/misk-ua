'use client'

import { MailApp } from '@/components/mail/mail-app'

/** Prywatne → Poczta: prywatne skrzynki osoby (Gmail, Onet…), widoczne tylko dla niej i nieudostępniane w firmie. */
export default function PrywatnaPocztaPage() {
  return <MailApp scope="private" />
}
