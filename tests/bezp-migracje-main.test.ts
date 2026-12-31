import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import path from 'path'

// „Migracje bazy” ma sekret produkcyjnej bazy. Ręczne uruchomienie (workflow_dispatch)
// z innej gałęzi niż main wykonałoby skrypt i pliki scripts/ z tej gałęzi na produkcji.
const file = path.resolve(__dirname, '../.github/workflows/migracje-bazy.yml')

function jobBlock(yml: string, job: string): string {
  const lines = yml.split('\n')
  const start = lines.findIndex(l => l === `  ${job}:`)
  if (start < 0) return ''
  const out: string[] = []
  for (const l of lines.slice(start + 1)) {
    if (/^ {2}\S/.test(l) || /^\S/.test(l)) break
    out.push(l)
  }
  return out.join('\n')
}

describe('workflow Migracje bazy – tylko z main', () => {
  const yml = readFileSync(file, 'utf8')

  it('job z sekretem bazy ma warunek github.ref == refs/heads/main', () => {
    const block = jobBlock(yml, 'migracje')
    expect(block).toContain('SUPABASE_DB_URL')
    const ifLine = block.split('\n').find(l => /^ {4}if:/.test(l)) ?? ''
    expect(ifLine).toMatch(/github\.ref\s*==\s*'refs\/heads\/main'/)
  })

  it('każdy job z sekretem bazy ma ten warunek', () => {
    const jobs = [...yml.matchAll(/^ {2}([\w-]+):\s*$/gm)].map(m => m[1])
    for (const job of jobs) {
      const block = jobBlock(yml, job)
      if (!block.includes('SUPABASE_DB_URL')) continue
      expect(block, job).toMatch(/^ {4}if:.*github\.ref\s*==\s*'refs\/heads\/main'/m)
    }
  })
})
