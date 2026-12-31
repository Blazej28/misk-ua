/** Тексти банера «Вас запрошено до компанії» (користувач приймає запрошення одним кліком). Версія UA. */
export const INVITE_BANNER_TEXTS = {
  title: (company: string) => `Вас запрошено до компанії ${company}`,
  details: (role: string, from: string | null) => `Роль: ${role}` + (from ? ` · запрошує: ${from}` : ''),
  accept: 'Надіслати посилання',
  linkSent: (email: string, company: string) =>
    `Ми надіслали посилання на ${email}. Відкрийте його, і компанія ${company} з’явиться у вашому списку компаній.`,
  linkOnly: 'До компанії можна приєднатися лише за посиланням з листа',
  decline: 'Відхилити',
  declined: 'Запрошення відхилено',
  notFound: 'Запрошення не існує або вже використане',
  badRequest: 'Некоректний запит',
  login: 'Увійдіть знову',
  roles: {
    company_owner: 'Власник',
    company_admin: 'Адміністратор',
    accountant: 'Бухгалтер',
    hr: 'Кадри',
    invoicer: 'Фактурист',
    viewer: 'Лише перегляд',
    employee: 'Працівник',
  } as Record<string, string>,
} as const
