import { FEATURES_PATHS, type FeatureGroup, type FeaturesAudience, forAudience, type FeaturesContent } from './features-types'

/** Lista funkcji jako zwykły tekst (Markdown) – do skopiowania, wklejenia do ChatGPT albo wysłania mailem. */

function groupText(g: FeatureGroup, whereLabel: string): string {
  const lines = [`### ${g.title}`]
  if (g.lead) lines.push(g.lead)
  for (const i of g.items) lines.push(`- **${i.name}** – ${i.text}${i.where ? ` (${whereLabel}: ${i.where})` : ''}`)
  return lines.join('\n')
}

/** Wartość parametru w języku wersji (np. FEATURES_PATHS.value.ksiegowa); stare 'ksiegowa' / 'klient' też działają. */
export function parseAudience(v: string | null | undefined): FeaturesAudience {
  if (v === FEATURES_PATHS.value.ksiegowa || v === 'ksiegowa') return 'ksiegowa'
  if (v === FEATURES_PATHS.value.klient || v === 'klient') return 'klient'
  return 'wszystko'
}

export function featuresText(c: FeaturesContent, audience: FeaturesAudience, siteUrl?: string): string {
  const out: string[] = [`# ${c.textVersion.docTitle}`, `${c.updatedLabel}: ${c.updated}`, '', c.contact.slogan, '']

  if (c.news && c.news.items.length) {
    const tag = (f: 'biuro' | 'firma' | 'oba') => (c.tags ? ` [${c.tags[f]}]` : '')
    out.push(`## ${c.news.title}`, c.news.lead, '')
    for (const n of [...c.news.items].filter(n => forAudience(n.for, audience)).sort((x, y) => y.date.localeCompare(x.date)))
      out.push(`- ${n.date} – **${n.name}**${audience === 'wszystko' ? tag(n.for) : ''} – ${n.text}`)
    out.push('')
  }

  if (audience !== 'klient') {
    const a = c.accountant
    out.push(`## ${a.title}`, a.lead, '', `### ${a.savingsTitle}`)
    out.push(`| ${a.savingsHead.join(' | ')} |`, `|${a.savingsHead.map(() => '---').join('|')}|`)
    for (const r of a.savings) out.push(`| ${r.firm} | ${r.docs} | ${r.office} | ${r.misk} | ${r.saved} | ${r.pct} |`)
    out.push('', a.savingsNote, '', `### ${a.breakdownTitle}`)
    out.push(`| ${a.breakdownHead.join(' | ')} |`, `|${a.breakdownHead.map(() => '---').join('|')}|`)
    for (const r of a.breakdown) out.push(`| ${r.task} | ${r.office} | ${r.misk} | ${r.how} |`)
    out.push('', a.disclaimer, '', `## ${a.featuresTitle}`, '')
    for (const g of a.groups) out.push(groupText(g, c.textVersion.whereLabel), '')
  }

  {
    const k = c.client
    if (audience === 'klient') out.push(`## ${k.title}`, k.lead, '')
    else out.push(`## ${c.pages.clientsTitle}`, c.pages.clientsLead, '')
    for (const g of k.groups) out.push(groupText(g, c.textVersion.whereLabel), '')
    if (c.roadmap && c.roadmap.items.length) {
      out.push(`## ${c.roadmap.title}`, c.roadmap.lead, '')
      for (const i of c.roadmap.items.filter(i => forAudience(i.for, audience))) out.push(`- **${i.name}**${i.when ? ` (${i.when})` : ''} – ${i.text}`)
      out.push('')
    }
    if (c.upcoming && c.upcoming.items.length) {
      out.push(`## ${c.upcoming.title}`, c.upcoming.lead, '')
      for (const i of c.upcoming.items) out.push(`- **${i.name}** – ${i.text}`)
      out.push('')
    }
  }

  out.push(`---`, `${c.contact.title} ${c.contact.lead}`, `E-mail: ${c.contact.email}`)
  if (siteUrl) out.push(`${c.textVersion.sourceLine}: ${siteUrl}`)
  return out.join('\n').replace(/\n{3,}/g, '\n\n') + '\n'
}
