/** „Czego od Ciebie potrzebujemy”: postęp załatwiania próśb księgowej w tej wizycie na stronie. */
export function needsProgress(open: number, doneNow: number): { percent: number; label: string } {
  const o = Math.max(0, Math.floor(open))
  const d = Math.max(0, Math.floor(doneNow))
  const total = o + d
  if (!total) return { percent: 100, label: 'Wszystko załatwione' }
  return {
    percent: Math.round((d / total) * 100),
    label:
      o === 0
        ? 'Wszystko załatwione'
        : `Do załatwienia: ${o} ${o === 1 ? 'sprawa' : o % 10 >= 2 && o % 10 <= 4 && (o % 100 < 12 || o % 100 > 14) ? 'sprawy' : 'spraw'}`,
  }
}
