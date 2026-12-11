'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import t from '@/components/public-site/tutorials.module.css'
import { TutorialArt } from '@/components/public-site/tutorial-art'
import type { SceneSide, Tutorial, TutorialsContent } from '@/lib/marketing/tutorials-types'

/**
 * Odtwarzacz samouczka: scenki jedna po drugiej, napisy i lektor (głos przeglądarki w języku wersji).
 * Wspólny dla PL, SK i UA. Bez lektora (wyłączony albo brak głosu) scenki przechodzą same po czasie czytania.
 */

function Side({ side, brand }: { side: SceneSide; brand: string }) {
  if (side.kind === 'phone') {
    return (
      <div className={t.phone}>
        <div className={t.scr}>
          <div className={t.wah}><b>MS</b> {side.title || brand}</div>
          <div className={t.msgs}>
            {side.msgs.map((m, i) => (
              <div key={i} className={`${t.m} ${m.from === 'me' ? t.me : t.it}`} style={{ animationDelay: `${0.3 + i * 1.1}s` }}>
                {m.voice && (
                  <div className={t.voice}>
                    <span className={t.wave}>{Array.from({ length: 18 }, (_, k) => <i key={k} style={{ height: 4 + ((k * 7) % 13), animationDelay: `${k * 0.05}s` }} />)}</span>
                    <small>{m.voice}</small>
                  </div>
                )}
                {m.file && <div className={t.file}>📎 {m.file}</div>}
                {m.text}
              </div>
            ))}
          </div>
        </div>
      </div>
    )
  }
  if (side.kind === 'app') {
    return (
      <div className={t.app}>
        <div className={t.apph}>{side.title}</div>
        {side.tabs && (
          <div className={t.tabs}>{side.tabs.map((x, i) => <span key={x} className={i === (side.active ?? 0) ? t.tabOn : ''}>{x}</span>)}</div>
        )}
        {side.rows?.map((r, i) => (
          <div key={i} className={`${t.row} ${r.hl ? t.hl : ''}`}>
            <span>
              <b>{r.text}</b>
              {r.sub && <span className={t.rowSub}>{r.sub}</span>}
              {r.tag && <span className={`${t.tag} ${r.tone === 'warn' ? t.warn : r.tone === 'info' ? t.info : ''}`}>{r.tag}</span>}
            </span>
            {r.action && <span className={t.act}>{r.action}</span>}
          </div>
        ))}
        {side.card && (
          <div className={t.card}>
            <b>{side.card.title}</b>
            <span>{side.card.text}</span>
            {side.card.buttons && <div className={t.btns}>{side.card.buttons.map((b, i) => <span key={b} className={i === 0 ? t.yes : ''}>{b}</span>)}</div>}
          </div>
        )}
        {side.chart && (
          <div className={t.chart}>{side.chart.map((c, i) => <span key={i}><i className={t.plan} style={{ ['--h' as string]: `${c.plan}%` }} /><i style={{ ['--h' as string]: `${c.real}%` }} /></span>)}</div>
        )}
        {side.note && <div className={t.note}>{side.note}</div>}
      </div>
    )
  }
  if (side.kind === 'doc') {
    return (
      <div className={t.doc}>
        <b>{side.title}</b>
        {side.lines.map((l, i) => <span key={i}>{l}</span>)}
        {side.amount && <strong>{side.amount}</strong>}
        {side.stamp && <em className={t.stamp}>{side.stamp}</em>}
      </div>
    )
  }
  return (
    <div className={t.end}>
      <b>{side.title}</b>
      <span>{side.text}</span>
    </div>
  )
}

export function TutorialPlayer({ tut, c }: { tut: Tutorial; c: TutorialsContent }) {
  const n = tut.scenes.length
  const [cur, setCur] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [ended, setEnded] = useState(false)
  const [voiceOn, setVoiceOn] = useState(true)
  const [progress, setProgress] = useState(0)
  const token = useRef(0)
  const timers = useRef<number[]>([])

  const clear = useCallback(() => {
    token.current++
    timers.current.forEach(id => window.clearTimeout(id))
    timers.current = []
    try { window.speechSynthesis?.cancel() } catch { /* brak syntezy mowy */ }
  }, [])

  useEffect(() => clear, [clear])
  useEffect(() => {
    try { window.speechSynthesis?.getVoices() } catch { /* brak */ }
  }, [])

  const pickVoice = useCallback(() => {
    try {
      const all = window.speechSynthesis?.getVoices() ?? []
      const base = c.voiceLang.slice(0, 2).toLowerCase()
      const mine = all.filter(v => v.lang.toLowerCase().startsWith(base))
      return mine.find(v => /Google|Natural|Online|Neural/i.test(v.name)) ?? mine[0] ?? null
    } catch { return null }
  }, [c.voiceLang])

  const run = useCallback((i: number) => {
    clear()
    const my = token.current
    const text = tut.scenes[i].say
    const est = Math.max(4500, text.length * 68)
    const start = Date.now()
    setProgress(0)
    const tick = () => {
      if (my !== token.current) return
      setProgress(Math.min(100, ((Date.now() - start) / est) * 100))
      timers.current.push(window.setTimeout(tick, 250))
    }
    tick()
    let finished = false
    const done = () => {
      if (finished || my !== token.current) return
      finished = true
      setProgress(100)
      if (i < n - 1) {
        timers.current.push(window.setTimeout(() => { if (my !== token.current) return; setCur(i + 1); run(i + 1) }, 900))
      } else {
        setPlaying(false)
        setEnded(true)
      }
    }
    const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined
    if (voiceOn && synth) {
      try {
        const u = new SpeechSynthesisUtterance(text)
        u.lang = c.voiceLang
        const v = pickVoice()
        if (v) u.voice = v
        u.onend = done
        u.onerror = () => { timers.current.push(window.setTimeout(done, est)) }
        synth.speak(u)
        // zapas: gdy przeglądarka nie odezwie się wcale, idziemy dalej po czasie czytania
        timers.current.push(window.setTimeout(() => { if (!synth.speaking) done() }, est + 6000))
      } catch { timers.current.push(window.setTimeout(done, est)) }
    } else {
      timers.current.push(window.setTimeout(done, est))
    }
  }, [clear, c.voiceLang, n, pickVoice, tut.scenes, voiceOn])

  const go = (i: number) => {
    const k = (i + n) % n
    setCur(k)
    setEnded(false)
    if (playing) run(k)
    else { clear(); setProgress(0) }
  }

  const toggle = () => {
    if (playing) { setPlaying(false); clear(); return }
    const k = ended ? 0 : cur
    setEnded(false)
    setCur(k)
    setPlaying(true)
    run(k)
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA') return
      if (e.key === 'ArrowRight') go(cur + 1)
      if (e.key === 'ArrowLeft') go(cur - 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return (
    <div className={t.player}>
      <div className={t.stage}>
        <span className={t.num}>{cur + 1} / {n}</span>
        {tut.scenes.map((s, i) => (
          <div key={i} className={`${t.scene} ${i === cur ? t.on : ''}`} aria-hidden={i !== cur}>
            <TutorialArt art={s.art} className={t.art} />
            <div className={t.side}>{i === cur && <Side side={s.side} brand={c.appName} />}</div>
          </div>
        ))}
      </div>
      <div className={t.bar}><i style={{ width: `${progress}%` }} /></div>
      <p className={t.sub} aria-live="polite">{tut.scenes[cur].say}</p>
      <div className={t.ctrl}>
        <button type="button" className={t.main} onClick={toggle}>{playing ? `❚❚ ${c.ui.pause}` : ended ? `↺ ${c.ui.again}` : `▶ ${c.ui.play}`}</button>
        <button type="button" onClick={() => go(cur - 1)} aria-label={c.ui.prev}>◀</button>
        <button type="button" onClick={() => go(cur + 1)} aria-label={c.ui.next}>▶▶</button>
        <label className={t.vo}>
          <input type="checkbox" checked={voiceOn} onChange={e => { setVoiceOn(e.target.checked); if (playing) { clear(); setPlaying(false) } }} /> {c.ui.voice}
        </label>
        <div className={t.dots}>
          {tut.scenes.map((_, i) => (
            <button key={i} type="button" className={i === cur ? t.dotOn : ''} onClick={() => go(i)} aria-label={`${c.ui.scene} ${i + 1}`}>{i + 1}</button>
          ))}
        </div>
      </div>
    </div>
  )
}
