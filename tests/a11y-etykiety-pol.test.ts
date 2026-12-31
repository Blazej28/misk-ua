/**
 * Dostępność (WCAG 2.2 AA 1.3.1 / 4.1.2, audyt 18.12.2026 A11Y-R3-03): pole formularza stojące zaraz po <Label>
 * musi mieć nazwę dla czytnika ekranu. <Label> bez htmlFor nie łączy się z polem obok, więc pole
 * potrzebuje aria-label (albo id + <Label htmlFor>). Test przegląda app/ i components/ i pada na każdym
 * nowym polu bez nazwy. Naprawa: dopisz aria-label z tekstem etykiety albo połącz htmlFor/id.
 * Czułość sprawdzona mutacją: usunięcie aria-label z pola „NIP” w edytorze faktury – test pada.
 */
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(__dirname, '..')
const CONTROLS = 'Input|Textarea|select|input|AddressAutocomplete|SearchableSelect|Select'
// <Label …>tekst</Label>, potem tylko komentarze JSX i otwierające <div>, potem pole
const RE = new RegExp(
  `<Label((?:\\s[^>]*?)?)>([^<]*?)</Label>(\\s*(?:\\{/\\*[\\s\\S]*?\\*/\\}\\s*)*(?:<div\\b[^>]*>\\s*)*)<(${CONTROLS})\\b`,
  'g',
)

function files(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) return e.name === 'node_modules' ? [] : files(p)
    return p.endsWith('.tsx') ? [p] : []
  })
}

/** Koniec znacznika otwierającego od pozycji i, z pominięciem {…} i napisów. */
function tagEnd(s: string, i: number): number {
  let depth = 0
  let q: string | null = null
  for (; i < s.length; i++) {
    const c = s[i]
    if (q) {
      if (c === q && s[i - 1] !== '\\') q = null
      continue
    }
    if (c === '"' || c === "'" || (depth > 0 && c === '`')) q = c
    else if (c === '{') depth++
    else if (c === '}') depth--
    else if (c === '>' && depth === 0) return i
  }
  return -1
}

export function unnamedFields(src: string): string[] {
  const out: string[] = []
  for (const m of src.matchAll(RE)) {
    const [all, labelAttrs, labelText, , ctrl] = m
    if (/htmlFor/.test(labelAttrs)) continue
    let at = m.index! + all.length
    if (ctrl === 'Select') {
      const t = src.indexOf('<SelectTrigger', at)
      const close = src.indexOf('</Select>', at)
      if (t < 0 || (close >= 0 && t > close)) continue
      at = t + '<SelectTrigger'.length
    }
    const attrs = src.slice(at, tagEnd(src, at))
    if (/\b(id|aria-label|aria-labelledby)=/.test(attrs)) continue
    if (ctrl === 'input' && /\{\.\.\./.test(attrs)) continue
    out.push(`${labelText.replace(/\s+/g, ' ').trim().slice(0, 60)} (${ctrl})`)
  }
  return out
}

describe('A11Y-R3-03: pola formularzy mają nazwę', () => {
  it('wykrywa pole bez nazwy i akceptuje aria-label / htmlFor', () => {
    expect(unnamedFields('<Label>NIP</Label>\n<Input value={x} onChange={e => f(e)} />')).toEqual(['NIP (Input)'])
    expect(unnamedFields('<Label>NIP</Label><div className="flex"><Input value={x} /></div>')).toHaveLength(1)
    expect(unnamedFields('<Label>NIP</Label><Input aria-label="NIP" value={x} />')).toEqual([])
    expect(unnamedFields('<Label htmlFor="nip">NIP</Label><Input id="nip" />')).toEqual([])
    expect(
      unnamedFields('<Label>Typ</Label><Select value={v}><SelectTrigger><SelectValue /></SelectTrigger></Select>'),
    ).toEqual(['Typ (Select)'])
    expect(
      unnamedFields(
        '<Label>Typ</Label><Select><SelectTrigger aria-label="Typ"><SelectValue /></SelectTrigger></Select>',
      ),
    ).toEqual([])
  })

  it('żadne pole po <Label> w app/ i components/ nie jest bez nazwy', () => {
    const bad: string[] = []
    for (const f of [...files(path.join(ROOT, 'app')), ...files(path.join(ROOT, 'components'))]) {
      for (const x of unnamedFields(fs.readFileSync(f, 'utf8'))) bad.push(`${path.relative(ROOT, f)}: ${x}`)
    }
    expect(bad, `Pola bez nazwy dla czytnika ekranu (dopisz aria-label albo htmlFor/id):\n${bad.join('\n')}`).toEqual(
      [],
    )
  })
})
