/** Teksty: dokument z NIP innej firmy osoby (WhatsApp, e-mail, czat MiSKi, Moje dokumenty). */
export const CM_T = {
  routed: (o: { target: string; nip: string; party: 'buyer' | 'seller' | 'other'; current: string }) =>
    `🏢 ${o.party === 'buyer' ? 'Код покупця' : o.party === 'seller' ? 'Код продавця' : 'Код'} ${o.nip} на документі – це ваша фірма ${o.target}, тож я зберегла його там (а не у фірмі ${o.current}).`,
  sameInTarget: (target: string, when: string) =>
    `♻️ Цей файл уже є у фірмі ${target} (додано ${when}) – вдруге я його не зберегла.`,
  emailHint: (target: string, nip: string) =>
    `⚠️ Код ${nip} на документі належить вашій фірмі ${target}. Перенесете його в Мої документи → ⋯ → «Перенести до фірми з кодом покупця».`,
  noTarget: 'На документі немає коду жодної іншої вашої фірми – не знаю, куди його перенести.',
  gone: 'Цього документа вже немає або його вже перенесено.',
  booked:
    'Документ уже проведено як рахунок у цій фірмі – видаліть цей рахунок і додайте документ ще раз у другій фірмі.',
  moveFailed: 'Не вдалося перенести документ.',
  movedNote: 'Код компанії є в документі (збережено в компанії з кодом покупця)',
  ui: {
    confirm: (name: string, nip: string) => `Цей документ для фірми ${name} (код ${nip}). Перенести його туди?`,
    done: (name: string) => `Перенесено до фірми ${name}`,
    checkFailed: 'Не вдалося перевірити фірму',
    failed: 'Не вдалося перенести документ',
  },
}
