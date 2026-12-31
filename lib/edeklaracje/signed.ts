/**
 * Podpisana deklaracja (XAdES otoczony) przed wysyłką do bramki e-Deklaracji:
 * – treść musi być dokładnie tą deklaracją, którą program przygotował (ten sam podatnik, okres i kwoty),
 * – podpis musi się zgadzać z treścią (skróty i wartość podpisu, kluczem z certyfikatu w pliku).
 * Czy certyfikat jest kwalifikowany i ważny, rozstrzyga bramka MF – program nie ma list zaufania.
 */
import { createHash, createVerify, type KeyLike } from 'crypto'
import { DOMParser } from '@xmldom/xmldom'
import { ExclusiveCanonicalization, SignedXml } from 'xml-crypto'

const DS = 'http://www.w3.org/2000/09/xmldsig#'
const MORE = 'http://www.w3.org/2001/04/xmldsig-more#'

export const NOT_DECLARATION =
  'To nie jest podpisana deklaracja (brak podpisu XAdES otoczonego albo elementu Deklaracja). Podpisz cały plik pobrany przyciskiem „Plik do podpisu”.'
export const OTHER_CONTENT =
  'Podpisany plik ma inną treść niż deklaracja przygotowana w tej wysyłce (inny podatnik, okres albo kwoty). Pobierz „Plik do podpisu” przy tej wysyłce, podpisz go bez zmian i wgraj jeszcze raz.'
export const BAD_SIGNATURE =
  'Podpis nie zgadza się z treścią pliku – plik zmieniono po podpisaniu albo podpis jest uszkodzony. Podpisz deklarację jeszcze raz.'
export const UNCHECKED_SIGNATURE =
  'Program nie zna algorytmu tego podpisu, więc sprawdził tylko treść deklaracji. Podpis zweryfikuje bramka MF.'

type Node_ = {
  nodeType: number
  localName?: string | null
  namespaceURI?: string | null
  nodeValue?: string | null
  childNodes: ArrayLike<Node_>
  removeChild(n: Node_): unknown
  getAttribute?(name: string): string | null
}

function parseRoot(xml: string): Node_ | null {
  // Deklaracje nie mają DOCTYPE; encje i atrybuty domyślne z niego zmieniałyby podpisaną treść
  if (/<!DOCTYPE/i.test(xml)) return null
  try {
    const doc = new DOMParser({
      onError: (level: string, msg: string) => {
        if (level !== 'warning') throw new Error(msg)
      },
    } as never).parseFromString(xml.replace(/^\uFEFF/, ''), 'application/xml')
    return (doc.documentElement as unknown as Node_) ?? null
  } catch {
    return null
  }
}

const children = (n: Node_) => Array.from(n.childNodes)
const isSignature = (n: Node_) => n.nodeType === 1 && n.localName === 'Signature' && n.namespaceURI === DS

function countSignatures(n: Node_): number {
  return children(n).reduce((sum, c) => sum + (isSignature(c) ? 1 : 0) + countSignatures(c), 0)
}

/** Treść bez podpisu, komentarzy i samych odstępów między znacznikami (aplikacje do podpisu dodają nowe wiersze). */
function contentOf(root: Node_): string {
  const clean = (n: Node_) => {
    const kids = children(n)
    const hasElements = kids.some(c => c.nodeType === 1)
    for (const c of kids) {
      const blank = c.nodeType === 3 && hasElements && !String(c.nodeValue ?? '').trim()
      if (blank || c.nodeType === 8 || (n === root && isSignature(c))) n.removeChild(c)
      else if (c.nodeType === 1) clean(c)
    }
  }
  clean(root)
  return String(new ExclusiveCanonicalization().process(root as never, {}))
}

function hash(name: string, uri: string) {
  return class {
    getAlgorithmName = () => uri
    getHash = (xml: string) => createHash(name).update(xml, 'utf8').digest('base64')
  }
}

function signer(name: string, uri: string, ec: boolean) {
  return class {
    getAlgorithmName = () => uri
    getSignature = (): never => {
      throw new Error('tylko sprawdzanie')
    }
    verifySignature = (material: string, key: KeyLike, value: string) =>
      createVerify(name)
        .update(material, 'utf8')
        .verify(ec ? { key: key as string, dsaEncoding: 'ieee-p1363' } : (key as string), value, 'base64')
  }
}

function verifier() {
  const sig = new SignedXml({ getCertFromKeyInfo: SignedXml.getCertFromKeyInfo })
  const s = sig as unknown as {
    HashAlgorithms: Record<string, unknown>
    SignatureAlgorithms: Record<string, unknown>
  }
  s.HashAlgorithms[`${MORE}sha384`] = hash('sha384', `${MORE}sha384`)
  s.SignatureAlgorithms[`${MORE}rsa-sha384`] = signer('RSA-SHA384', `${MORE}rsa-sha384`, false)
  for (const n of ['256', '384', '512'])
    s.SignatureAlgorithms[`${MORE}ecdsa-sha${n}`] = signer(`SHA${n}`, `${MORE}ecdsa-sha${n}`, true)
  return sig
}

export type SignedCheck = { ok: true; warning?: string } | { ok: false; error: string }

/** prepared – deklaracja z „Plik do podpisu”; signed – plik wgrany przez użytkownika. */
export function checkSignedDeclaration(prepared: string, signed: string): SignedCheck {
  const root = parseRoot(signed)
  const signature = root ? children(root).find(isSignature) : undefined
  // Dokładnie jeden podpis, bezpośrednio w deklaracji: podpis schowany głębiej mógłby obejmować inną treść
  if (!root || root.localName !== 'Deklaracja' || !signature || countSignatures(root) !== 1)
    return { ok: false, error: NOT_DECLARATION }
  const original = parseRoot(prepared)
  const rootId = root.getAttribute?.('Id') || root.getAttribute?.('ID') || root.getAttribute?.('id')

  let warning: string | undefined
  const sig = verifier()
  try {
    sig.loadSignature(signature as never)
    const whole = (sig as unknown as { references: { uri?: string }[] }).references.some(
      r => r.uri === '' || (!!rootId && r.uri === `#${rootId}`),
    )
    if (!whole) return { ok: false, error: BAD_SIGNATURE }
    if (!sig.checkSignature(signed.replace(/^\uFEFF/, ''))) return { ok: false, error: BAD_SIGNATURE }
  } catch (e) {
    if (!/not supported/i.test((e as Error).message)) return { ok: false, error: BAD_SIGNATURE }
    warning = UNCHECKED_SIGNATURE
  }
  if (!original || contentOf(original) !== contentOf(root)) return { ok: false, error: OTHER_CONTENT }
  return warning ? { ok: true, warning } : { ok: true }
}
