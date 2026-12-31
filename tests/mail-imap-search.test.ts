import { describe, expect, it } from 'vitest'
import { imapSearchUids, type ImapSearchClient } from '@/lib/mail/imap-search'

const mails = [
  { uid: 10, envelope: { subject: 'Faktura za personel', from: [{ name: 'Jan', address: 'jan@x.pl' }], to: [] } },
  {
    uid: 11,
    envelope: { subject: 'Spotkanie', from: [{ name: 'Persona Sp. z o.o.', address: 'biuro@p.pl' }], to: [] },
  },
  { uid: 12, envelope: { subject: 'Inne', from: [{ name: 'Ola', address: 'ola@x.pl' }], to: [] } },
]

function fake(opts: { refuseOr?: boolean; refuseAll?: boolean; emptyOr?: boolean }) {
  const calls: object[] = []
  const client: ImapSearchClient = {
    async search(query) {
      calls.push(query)
      if (opts.refuseAll) return false
      const q = query as Record<string, unknown>
      if ('or' in q) {
        if (opts.refuseOr) return false
        if (opts.emptyOr) return []
        return [10, 11]
      }
      if ('subject' in q) return [10]
      if ('from' in q) return [11]
      return []
    },
    async fetchAll() {
      return mails
    },
  }
  return { client, calls }
}

describe('imapSearchUids – szukanie w poczcie IMAP', () => {
  it('serwer obsługuje OR: wynik z jednego zapytania', async () => {
    const { client, calls } = fake({})
    expect(await imapSearchUids(client, 'per', ['per'], 3)).toEqual([11, 10])
    expect(calls).toHaveLength(1)
  })

  it('serwer odmawia OR (np. op.pl): pyta o każde pole osobno', async () => {
    const { client } = fake({ refuseOr: true })
    expect(await imapSearchUids(client, 'per', ['per'], 3)).toEqual([11, 10])
  })

  it('OR zwraca pusto: też próbuje pól osobno', async () => {
    const { client } = fake({ emptyOr: true })
    expect(await imapSearchUids(client, 'per', ['per'], 3)).toEqual([11, 10])
  })

  it('serwer odmawia każdego SEARCH: przegląda nagłówki ostatnich maili', async () => {
    const { client } = fake({ refuseAll: true })
    expect(await imapSearchUids(client, 'per', ['per'], 3)).toEqual([11, 10])
    expect(await imapSearchUids(client, 'ola', ['ola'], 3)).toEqual([12])
  })

  it('błąd połączenia nie jest ukrywany jako „brak wyników”', async () => {
    const client: ImapSearchClient = {
      search: async () => {
        throw new Error('Connection closed')
      },
      fetchAll: async () => [],
    }
    await expect(imapSearchUids(client, 'per', ['per'], 3)).rejects.toThrow('Connection closed')
  })
})
