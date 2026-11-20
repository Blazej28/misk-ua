import { redirect } from 'next/navigation'

// Rozliczenia są teraz częścią pulpitu klienta (sekcja „Historia rozliczeń”)
export default function ClientSettlementsPage() {
  redirect('/client#rozliczenia')
}
