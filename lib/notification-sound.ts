'use client'

/** Dźwięk przy dymku o nowej wiadomości – ustawienie na tym urządzeniu (Ustawienia › Powiadomienia). */
const KEY = 'notification-sound'

export function soundEnabled(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'off'
  } catch {
    return true
  }
}

export function setSoundEnabled(on: boolean) {
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off')
  } catch {}
}

let ctx: AudioContext | null = null

/** Krótki, cichy dwutonowy sygnał (bez pliku dźwiękowego). Przeglądarka może go zablokować przed pierwszym kliknięciem. */
export function playNotificationSound(force = false) {
  if (!force && !soundEnabled()) return
  try {
    const AC =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AC) return
    ctx = ctx ?? new AC()
    if (ctx.state === 'suspended') void ctx.resume()
    const now = ctx.currentTime
    ;[880, 1320].forEach((freq, i) => {
      const o = ctx!.createOscillator()
      const g = ctx!.createGain()
      o.type = 'sine'
      o.frequency.value = freq
      const t = now + i * 0.14
      g.gain.setValueAtTime(0.0001, t)
      g.gain.exponentialRampToValueAtTime(0.12, t + 0.02)
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18)
      o.connect(g).connect(ctx!.destination)
      o.start(t)
      o.stop(t + 0.2)
    })
  } catch {}
}
