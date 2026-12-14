/**
 * Тексти «Підтвердьте, що це ваша компанія» (UA). Без KSeF, білого списку ПДВ і Open Banking в UA –
 * підтверджує адміністратор MiSK (/nimda/potwierdzenie-firm) після контакту з власником.
 */
export const CV_T = {
  ksefAvailable: false,
  whitelistAvailable: false,
  bannerTitle: "Підтвердьте, що це ваша компанія",
  bannerText:
    "Будь-хто може ввести в MiSK будь-який код ЄДРПОУ або РНОКПП, тому просимо підтвердити, що компанія ваша. До того часу рахунки, виставлені в MiSK, не потрапляють автоматично до Закупівель інших компаній, які користуються MiSK.",
  ways: [] as { label: string; href: string; text: string }[],
  checkNow: "Перевірити зараз",
  checking: "Перевіряю…",
  stillUnverified: "Підтвердження ще немає. Напишіть нам – підтвердимо вручну.",
  verifiedNow: "Компанію підтверджено – дякуємо!",
  contact:
    "Напишіть на kontakt@mojasuperksiegowa.pl з адреси компанії або надішліть виписку з ЄДР – адміністратор MiSK підтвердить компанію.",
  methods: {
    legacy: "firma sprzed potwierdzania",
    ksef: "połączenie z KSeF",
    bank_whitelist: "rachunek z białej listy VAT",
    bank_holder: "rachunek w banku na firmę",
    admin: "potwierdzona przez administratora MiSK",
    demo: "demo",
  } as Record<string, string>,
};
