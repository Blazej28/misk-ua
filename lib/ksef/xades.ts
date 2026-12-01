/**
 * Dokument logowania do KSeF (AuthTokenRequest) i jego podpis XAdES.
 *
 * - buildAuthTokenRequest: niepodpisany XML z wyzwaniem (challenge) i NIP-em firmy.
 *   Ten plik klient podpisuje Profilem Zaufanym albo podpisem kwalifikowanym.
 * - signAuthTokenRequest: podpis XAdES (enveloped) kluczem certyfikatu KSeF – EC albo RSA.
 *   Używa go nasz certyfikat (KSEF_CERT_PEM) i opcja „Certyfikat KSeF” w oknie łączenia.
 */
import { createHash, createPrivateKey, createSign } from 'crypto'
import { ExclusiveCanonicalization } from 'xml-crypto'
import { DOMParser } from '@xmldom/xmldom'

export const AUTH_TOKEN_NS = 'http://ksef.mf.gov.pl/auth/token/2.1'

function sha256Base64(data: Buffer): string {
  return createHash('sha256').update(data).digest('base64')
}

function canonicalize(xmlString: string): Buffer {
  const doc = new DOMParser().parseFromString(xmlString, 'application/xml')
  const c14n = new ExclusiveCanonicalization()
  return Buffer.from(c14n.process(doc.documentElement as any, {}) as string, 'utf8')
}

export function buildAuthTokenRequest(challenge: string, contextNip: string): string {
  if (!contextNip || !/^\d{10}$/.test(contextNip)) {
    throw new Error(`contextNip is required for XAdES XML building — received: "${contextNip}"`)
  }
  if (!challenge || !/^[A-Za-z0-9-]{10,64}$/.test(challenge)) throw new Error('Nieprawidłowe wyzwanie KSeF')
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<AuthTokenRequest',
    ' xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"',
    ' xmlns:xsd="http://www.w3.org/2001/XMLSchema"',
    ` xmlns="${AUTH_TOKEN_NS}">`,
    `<Challenge>${challenge}</Challenge>`,
    `<ContextIdentifier><Nip>${contextNip}</Nip></ContextIdentifier>`,
    '<SubjectIdentifierType>certificateSubject</SubjectIdentifierType>',
    '</AuthTokenRequest>',
  ].join('')
}

/** Treść certyfikatu (base64 DER) z PEM albo z samego base64 */
export function certBodyFromPem(certPem: string): string {
  return certPem
    .split(/\r?\n/)
    .filter(l => !l.startsWith('-----') && l.trim() !== '')
    .join('')
    .replace(/\s+/g, '')
}

export function signAuthTokenRequest(docXml: string, certPem: string, keyPem: string, password = ''): string {
  const key = createPrivateKey({ key: keyPem, passphrase: password || undefined, format: 'pem' })
  const isEc = key.asymmetricKeyType === 'ec'
  if (!isEc && key.asymmetricKeyType !== 'rsa') {
    throw new Error('Obsługiwane są klucze EC i RSA')
  }
  const signatureMethod = isEc
    ? 'http://www.w3.org/2001/04/xmldsig-more#ecdsa-sha256'
    : 'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256'

  const certBody = certBodyFromPem(certPem)
  const certDigest = sha256Base64(Buffer.from(certBody, 'base64'))
  const signingTime = new Date().toISOString()
  const signatureId = 'Signature-1'
  const signedPropertiesId = 'SignedProperties-1'

  const docDigest = sha256Base64(canonicalize(docXml))

  const signedPropertiesXml = [
    '<xades:SignedProperties',
    ' xmlns:xades="http://uri.etsi.org/01903/v1.3.2#"',
    ' xmlns:ds="http://www.w3.org/2000/09/xmldsig#"',
    ` Id="${signedPropertiesId}">`,
    '<xades:SignedSignatureProperties>',
    `<xades:SigningTime>${signingTime}</xades:SigningTime>`,
    '<xades:SigningCertificateV2><xades:Cert><xades:CertDigest>',
    '<ds:DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"/>',
    `<ds:DigestValue>${certDigest}</ds:DigestValue>`,
    '</xades:CertDigest></xades:Cert></xades:SigningCertificateV2>',
    '</xades:SignedSignatureProperties>',
    '</xades:SignedProperties>',
  ].join('')

  const signedPropsDigest = sha256Base64(canonicalize(signedPropertiesXml))

  const signedInfoXml = [
    '<ds:SignedInfo xmlns:ds="http://www.w3.org/2000/09/xmldsig#">',
    '<ds:CanonicalizationMethod Algorithm="http://www.w3.org/2001/10/xml-exc-c14n#"/>',
    `<ds:SignatureMethod Algorithm="${signatureMethod}"/>`,
    '<ds:Reference URI="">',
    '<ds:Transforms>',
    '<ds:Transform Algorithm="http://www.w3.org/2000/09/xmldsig#enveloped-signature"/>',
    '<ds:Transform Algorithm="http://www.w3.org/2001/10/xml-exc-c14n#"/>',
    '</ds:Transforms>',
    '<ds:DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"/>',
    `<ds:DigestValue>${docDigest}</ds:DigestValue>`,
    '</ds:Reference>',
    `<ds:Reference URI="#${signedPropertiesId}" Type="http://uri.etsi.org/01903#SignedProperties">`,
    '<ds:Transforms><ds:Transform Algorithm="http://www.w3.org/2001/10/xml-exc-c14n#"/></ds:Transforms>',
    '<ds:DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"/>',
    `<ds:DigestValue>${signedPropsDigest}</ds:DigestValue>`,
    '</ds:Reference>',
    '</ds:SignedInfo>',
  ].join('')

  const s = createSign('SHA256')
  s.update(canonicalize(signedInfoXml))
  s.end()
  const signatureValue = (isEc ? s.sign({ key, dsaEncoding: 'ieee-p1363' }) : s.sign(key)).toString('base64')

  const signatureBlock = [
    `<ds:Signature xmlns:ds="http://www.w3.org/2000/09/xmldsig#" Id="${signatureId}">`,
    signedInfoXml,
    `<ds:SignatureValue>${signatureValue}</ds:SignatureValue>`,
    '<ds:KeyInfo><ds:X509Data>',
    `<ds:X509Certificate>${certBody}</ds:X509Certificate>`,
    '</ds:X509Data></ds:KeyInfo>',
    '<ds:Object>',
    `<xades:QualifyingProperties xmlns:xades="http://uri.etsi.org/01903/v1.3.2#" Target="#${signatureId}">`,
    `<xades:SignedProperties Id="${signedPropertiesId}">`,
    '<xades:SignedSignatureProperties>',
    `<xades:SigningTime>${signingTime}</xades:SigningTime>`,
    '<xades:SigningCertificateV2><xades:Cert><xades:CertDigest>',
    '<ds:DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"/>',
    `<ds:DigestValue>${certDigest}</ds:DigestValue>`,
    '</xades:CertDigest></xades:Cert></xades:SigningCertificateV2>',
    '</xades:SignedSignatureProperties>',
    '</xades:SignedProperties>',
    '</xades:QualifyingProperties>',
    '</ds:Object>',
    '</ds:Signature>',
  ].join('')

  return docXml.replace('</AuthTokenRequest>', `${signatureBlock}</AuthTokenRequest>`)
}

/**
 * Odczyt podpisanego pliku od klienta: wyzwanie, NIP i czy jest podpis.
 * Nie sprawdza podpisu kryptograficznie – to robi KSeF.
 */
export function readSignedAuthRequest(xml: string): { challenge: string | null; nip: string | null; signed: boolean } {
  let doc: any
  try {
    doc = new DOMParser({ onError: () => {} } as any).parseFromString(xml, 'application/xml')
  } catch {
    return { challenge: null, nip: null, signed: false }
  }
  let root = doc?.documentElement
  if (root && root.localName !== 'AuthTokenRequest') {
    const inner = root.getElementsByTagNameNS('*', 'AuthTokenRequest')
    root = inner && inner.length ? inner[0] : null
  }
  if (!root) return { challenge: null, nip: null, signed: false }
  const first = (name: string): string | null => {
    const els = root.getElementsByTagNameNS('*', name)
    return els && els.length ? String(els[0].textContent ?? '').trim() : null
  }
  const ctx = root.getElementsByTagNameNS('*', 'ContextIdentifier')
  let nip: string | null = null
  if (ctx && ctx.length) {
    const n = ctx[0].getElementsByTagNameNS('*', 'Nip')
    nip = n && n.length ? String(n[0].textContent ?? '').trim() : null
  }
  const sig = doc.documentElement.getElementsByTagNameNS('http://www.w3.org/2000/09/xmldsig#', 'Signature')
  const rootIsSig = doc.documentElement.localName === 'Signature'
  return { challenge: first('Challenge'), nip, signed: rootIsSig || !!(sig && sig.length) }
}
