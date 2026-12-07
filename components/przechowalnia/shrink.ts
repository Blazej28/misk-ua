/**
 * Zmniejszenie zdjęcia z aparatu przed wysłaniem (dłuższy bok do 2000 px, JPEG): serwer przyjmuje do ok. 4,5 MB
 * w jednym żądaniu, a zdjęcie z telefonu ma często 5–10 MB. Gdy przeglądarka nie umie odczytać pliku
 * (np. HEIC w Chrome), zostaje oryginał.
 */
export async function shrinkImage(file: File, maxSide = 2000, quality = 0.85): Promise<File> {
  if (!file.type.startsWith('image/')) return file
  if (file.size <= 1_200_000 && ['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return file
  try {
    const bmp = await createImageBitmap(file)
    const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height))
    const w = Math.round(bmp.width * scale)
    const h = Math.round(bmp.height * scale)
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    canvas.getContext('2d')?.drawImage(bmp, 0, 0, w, h)
    bmp.close()
    const blob = await new Promise<Blob | null>(res => canvas.toBlob(res, 'image/jpeg', quality))
    if (!blob) return file
    return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' })
  } catch {
    return file
  }
}

export const shrinkAll = (files: File[]) => Promise.all(files.map(f => shrinkImage(f)))

/** Zdjęcia do kompletu: każde osobno (zmniejszone), żeby żadne żądanie nie przekroczyło limitu. Zwraca błąd albo null. */
export async function uploadSetPhotos(setId: string, files: File[], fallbackError = 'Error'): Promise<string | null> {
  for (const f of await shrinkAll(files)) {
    const fd = new FormData()
    fd.append('file', f)
    const res = await fetch(`/api/przechowalnia/sets/${setId}/photos`, { method: 'POST', body: fd })
    if (!res.ok) return ((await res.json().catch(() => ({}))) as { error?: string }).error ?? fallbackError
  }
  return null
}
