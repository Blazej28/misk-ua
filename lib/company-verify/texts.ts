/** Teksty „Potwierdź, że to Twoja firma” (UA). Potwierdza administrator MiSK po kontakcie z właścicielem. */
export const CV_T = {
  /** KSeF to dowód tylko w PL */
  ksefAvailable: false,
  /** Biała lista VAT (wykaz podatników MF) – tylko PL */
  whitelistAvailable: false,
  bannerTitle: 'Підтвердьте, що це ваша компанія',
  bannerText:
    'Будь-хто може ввести в MiSK будь-який код ЄДРПОУ або РНОКПП, тому просимо підтвердити, що компанія ваша. До того часу рахунки, виставлені в MiSK, не потрапляють автоматично до Закупівель інших компаній, які користуються MiSK.',
  /**
   * UA nie ma automatycznego potwierdzenia (KSeF, biała lista, Open Banking), więc niepotwierdzona firma nie jest
   * blokowana: inaczej każda nowa firma czekałaby na ręczną decyzję administratora.
   */
  blocksActions: false,
  /** Komunikat przy zablokowanej czynności (1, miękkie blokady niepotwierdzonej firmy) */
  blockedSend:
    'Спочатку підтвердьте компанію (напишіть на kontakt@mojasuperksiegowa.pl). До того часу MiSK не надсилає рахунки і повідомлення контрагентам від імені цієї компанії.',
  blockedInvite:
    'Спочатку підтвердьте компанію (напишіть на kontakt@mojasuperksiegowa.pl). До того часу не можна запрошувати людей до цієї компанії та приймати запити на доступ.',
  ways: [] as { label: string; href: string; text: string }[],
  checkNow: 'Перевірити зараз',
  checking: 'Перевіряю…',
  stillUnverified: 'Підтвердження ще немає. Напишіть нам – підтвердимо вручну.',
  verifiedNow: 'Компанію підтверджено – дякуємо!',
  contact:
    'Напишіть на kontakt@mojasuperksiegowa.pl з адреси компанії або надішліть виписку з ЄДР – адміністратор MiSK підтвердить компанію.',
  methods: {
    legacy: 'firma sprzed potwierdzania',
    ksef: 'połączenie z KSeF',
    bank_whitelist: 'rachunek z białej listy VAT',
    bank_holder: 'рахунок у банку на компанію',
    admin: 'potwierdzona przez administratora MiSK',
    demo: 'demo',
  } as Record<string, string>,
}
