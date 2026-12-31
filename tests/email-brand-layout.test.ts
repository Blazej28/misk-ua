import { describe, expect, it, vi } from 'vitest'
import { brandedEmailHtml, brandedFrom, companyEmailHtml, notificationEmailHtml } from '@/lib/email/brand-layout'
import { emailCodeMessage, resetLink } from '@/lib/auth/email-code-texts'
import { parseResetLink } from '@/components/auth/password-reset-form'

describe('e-mail z kodem w szablonie MiSK', () => {
  it('ma logo, kod, hasło i stopkę kontaktową', () => {
    const m = emailCodeMessage('pl', 'register', '155948')
    const html = brandedEmailHtml(m.html)
    expect(html).toContain('/images/email/misk-logo.png')
    expect(html).toContain('155948')
    expect(html).toContain('mniej gonienia klientów')
    expect(html).toContain('kontakt@mojasuperksiegowa.pl')
    expect(m.text).toContain('155948')
    expect(m.sender).toBe('MiSK – Моя Інтерактивна Супер Бухгалтерка')
  })

  it('reset hasła: przycisk otwiera okno nowego hasła z wpisanym kodem (kod po #, nie trafia do serwera)', () => {
    const link = resetLink('https://www.misk.work/', 'Jan.Kowalski+x@Example.com', '012345')
    expect(link).toBe('https://www.misk.work/login#nowe-haslo=012345&e=jan.kowalski%2Bx%40example.com')
    const m = emailCodeMessage('pl', 'reset', '012345', link)
    const html = brandedEmailHtml(m.html)
    expect(html).toContain('Ustaw nowe hasło</a>')
    expect(html).toContain('href="https://www.misk.work/login#nowe-haslo=012345&amp;e=')
    expect(m.text).toContain(link)
    expect(parseResetLink(new URL(link).hash)).toEqual({ code: '012345', email: 'jan.kowalski+x@example.com' })
    expect(parseResetLink('#nowe-haslo=12&e=a@b.pl')).toBeNull()
    expect(parseResetLink('')).toBeNull()
    // Rejestracja bez linku
    expect(brandedEmailHtml(emailCodeMessage('pl', 'register', '012345').html)).not.toContain('#nowe-haslo')
  })

  it('e-mail w języku programu: logo z podpisem, treść i nadawca po niemiecku / ukraińsku', () => {
    const de = emailCodeMessage('de', 'reset', '111222', 'https://x.pl/login#nowe-haslo=111222&e=a%40b.pl')
    const html = brandedEmailHtml(de.html)
    expect(html).toContain('/images/email/misk-logo-de.png')
    expect(html).toContain('lang="de"')
    expect(html).toContain('Meine Interaktive Super-Buchhalterin')
    expect(de.subject).toContain('Passwort')
    expect(de.sender).toBe('MiSK – Meine Interaktive Super-Buchhalterin')
    expect(html).not.toContain('Dzień dobry')
    const uk = emailCodeMessage('uk', 'register', '111222')
    expect(brandedEmailHtml(uk.html)).toContain('/images/email/misk-logo-uk.png')
    expect(uk.text).toContain('Добрий день')
  })

  it('ucieka znaki HTML w treści', () => {
    const html = brandedEmailHtml({
      preheader: 'x',
      title: '<b>t</b>',
      intro: ['a & b'],
      slogan: 's',
      footerLines: [],
    })
    expect(html).toContain('&lt;b&gt;t&lt;/b&gt;')
    expect(html).toContain('a &amp; b')
  })
})

describe('powiadomienia z programu i wiadomości firm', () => {
  const button = { label: 'Otwórz', url: 'https://pl.misk.work/x' }

  it('powiadomienie: logo MiSK, tytuł, punkty listy i przycisk; treść użytkownika jest uciekana', () => {
    const html = notificationEmailHtml('Terminy', '• <b>pierwszy</b>\n• drugi\n\nDalej', button)
    expect(html).toContain('/images/email/misk-logo.png')
    expect(html).toContain('>Terminy</h1>')
    expect(html).toContain('&bull;&nbsp;&lt;b&gt;pierwszy&lt;/b&gt;</span>')
    expect(html).toContain('Otwórz</a>')
  })

  it('wiadomość firmy do klienta: nazwa firmy, bez logo i kontaktu MiSK', () => {
    const html = companyEmailHtml('RÓŻA SPÓŁKA Z OGRANICZONĄ ODPOWIEDZIALNOŚCIĄ', 'Faktura', button)
    expect(html).toContain('RÓŻA sp. z o.o.')
    expect(html).not.toContain('misk-logo')
    expect(html).not.toContain('kontakt@mojasuperksiegowa.pl')
  })

  it('nadawca: nazwa z adresem z EMAIL_FROM, znaki psujące nagłówek usunięte', () => {
    vi.stubEnv('EMAIL_FROM', 'Super Księgowa <faktury@example.test>')
    expect(brandedFrom('A, "B"\r\nBcc: x')).toBe('"A B Bcc: x" <faktury@example.test>')
    vi.unstubAllEnvs()
  })

  it('kod dla właściciela z zaproszenia mówi o wejściu do firmy, nie o zakładaniu konta', () => {
    for (const lang of ['pl', 'en', 'de', 'ru', 'uk'] as const) {
      const m = emailCodeMessage(lang, 'join', '155948')
      expect(m.text).toContain('155948')
      expect(m.subject).not.toBe(emailCodeMessage(lang, 'register', '155948').subject)
    }
    expect(emailCodeMessage('pl', 'join', '155948').text).not.toContain('nie założy konta')
  })
})
