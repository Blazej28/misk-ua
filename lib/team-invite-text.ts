import { waPhone } from '@/lib/hr/contracts/esign'

/** WhatsApp z gotowym zaproszeniem (wysyła zapraszająca osoba ze swojego telefonu). Bez numeru wybiera się rozmowę z listy. */
export function inviteWhatsAppUrl(i: { who: string; role: string; email: string; link: string; phone?: string }) {
  const text = `Добрий день! ${i.who} запрошує вас до програми MiSK (${i.role}).

Відкрийте посилання і прийміть запрошення:
${i.link}

Входьте з адресою: ${i.email}`
  return `https://wa.me/${waPhone(i.phone)}?text=${encodeURIComponent(text)}`
}
