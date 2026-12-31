import { describe, expect, it } from 'vitest'
import fs from 'fs'
import path from 'path'
import ts from 'typescript'

/**
 * 30.12.2026: okno z kodem leżało wewnątrz formularza dołączania. „Potwierdź” wysyłało oba formularze naraz, więc
 * razem ze sprawdzeniem kodu szedł nowy kod, a wpisany przestawał działać (kod przeszedł dopiero za 4. razem).
 */
const ROOT = path.join(__dirname, '..')
const read = (f: string) => fs.readFileSync(path.join(ROOT, f), 'utf8')

const screens = ['app', 'components']
  .flatMap(d => fs.readdirSync(path.join(ROOT, d), { recursive: true, encoding: 'utf8' }).map(f => path.join(d, f)))
  .filter(f => f.endsWith('.tsx') && read(f).includes('<EmailCodeDialog'))

function insideForm(file: string): boolean {
  const src = ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  let found = false
  const walk = (node: ts.Node, inForm: boolean) => {
    if (ts.isJsxSelfClosingElement(node) && node.tagName.getText() === 'EmailCodeDialog' && inForm) found = true
    const form = inForm || (ts.isJsxElement(node) && node.openingElement.tagName.getText() === 'form')
    ts.forEachChild(node, c => walk(c, form))
  }
  walk(src, false)
  return found
}

describe('okno „Wpisz kod z e-maila”', () => {
  it('jest na ekranie dołączania z zaproszenia', () => {
    expect(screens).toContain(path.join('app', 'join', '[token]', 'page.tsx'))
  })

  it.each(screens)('%s: okno leży poza formularzem', file => {
    expect(insideForm(file)).toBe(false)
  })

  it('potwierdzenie kodu nie dochodzi do formularza pod oknem', () => {
    expect(read('components/auth/email-code-dialog.tsx')).toContain('e.stopPropagation()')
  })
})
