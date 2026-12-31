import crypto from 'crypto'

/** Stały, nieistniejący adres konta demo (nie koliduje z prawdziwym e-mailem osoby). */
export function linkedDemoEmail(realUserId: string): string {
  const h = crypto
    .createHash('sha256')
    .update('demo-link:' + realUserId)
    .digest('hex')
    .slice(0, 20)
  return `demo-${h}@demo.misk.work`
}
