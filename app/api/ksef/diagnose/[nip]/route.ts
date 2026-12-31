import { ksefApiBase } from '@/lib/ksef/environment'
import { NextRequest, NextResponse } from 'next/server'
import { ksefHttp } from '@/lib/ksef/http'
import { createSign, createHash } from 'crypto'
import { ExclusiveCanonicalization } from 'xml-crypto'
import { DOMParser } from '@xmldom/xmldom'
import { getCertPem, getCertKey, getCertPassword } from '@/lib/ksef-env'
import { requireSuperAdminUser } from '@/lib/auth/company-access'
import { safeErrorText } from '@/lib/security/safe-error'
import { sleep } from '@/lib/utils'

export const maxDuration = 60

const BASE = ksefApiBase()

function sha256Base64(data: Buffer) {
  return createHash('sha256').update(data).digest('base64')
}
function canonicalize(xml: string): Buffer {
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  const c14n = new ExclusiveCanonicalization()
  return Buffer.from(c14n.process(doc.documentElement as unknown as Element, {}) as string, 'utf8')
}
function signEcdsa(data: Buffer, key: string, pass: string) {
  const s = createSign('SHA256')
  s.update(data)
  s.end()
  return s.sign({ key, passphrase: pass, dsaEncoding: 'ieee-p1363' }).toString('base64')
}

function buildXml(challenge: string, nip: string): string {
  const certPem = getCertPem()
  const keyPem = getCertKey()
  const pass = getCertPassword()

  const certBody = certPem
    .split('\n')
    .filter(l => !l.startsWith('-----') && l.trim() !== '')
    .join('')

  const certDigest = sha256Base64(Buffer.from(certBody, 'base64'))
  const signingTime = new Date().toISOString()
  const signatureId = 'Signature-1'
  const signedPropertiesId = 'SignedProperties-1'

  const docXml = [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<AuthTokenRequest',
    ' xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"',
    ' xmlns:xsd="http://www.w3.org/2001/XMLSchema"',
    ' xmlns="http://ksef.mf.gov.pl/auth/token/2.1">',
    `<Challenge>${challenge}</Challenge>`,
    `<ContextIdentifier><Nip>${nip}</Nip></ContextIdentifier>`,
    '<SubjectIdentifierType>certificateSubject</SubjectIdentifierType>',
    '</AuthTokenRequest>',
  ].join('')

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
    '<ds:SignatureMethod Algorithm="http://www.w3.org/2001/04/xmldsig-more#ecdsa-sha256"/>',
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

  const signedInfoCanon = canonicalize(signedInfoXml)
  const signatureValue = signEcdsa(signedInfoCanon, keyPem, pass)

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

export async function GET(request: NextRequest, { params }: { params: Promise<{ nip: string }> }) {
  const __u = await requireSuperAdminUser()
  if (__u.error) return __u.error
  const { nip } = await params
  const steps: any[] = []

  // Step 1: Challenge
  try {
    const { data } = await ksefHttp.post(`${BASE}/auth/challenge`)
    steps.push({ step: 1, name: 'challenge', ok: true, challenge: data.challenge })

    // Step 2: Build + submit XAdES
    const signedXml = buildXml(data.challenge, nip)

    // Decode the actual certificate from env to show subject/issuer
    let certInfo: Record<string, any> = {}
    try {
      const { X509Certificate } = await import('crypto')
      const certPem = getCertPem()
      const x509 = new X509Certificate(certPem)
      certInfo = {
        subject: x509.subject,
        issuer: x509.issuer,
        validFrom: x509.validFrom,
        validTo: x509.validTo,
        serialNumber: x509.serialNumber,
        fingerprint: x509.fingerprint,
        fingerprint256: x509.fingerprint256,
      }
    } catch (certDecodeErr: any) {
      // Fallback: manual base64 decode of cert body to extract readable info
      try {
        const certPem = getCertPem()
        const certBody = certPem
          .split('\n')
          .filter((l: string) => !l.startsWith('-----') && l.trim() !== '')
          .join('')
        const certDer = Buffer.from(certBody, 'base64')
        certInfo = {
          x509Error: certDecodeErr.message,
          certDerLength: certDer.length,
          certDerHexStart: certDer.slice(0, 32).toString('hex'),
          // Try to find NIP/PESEL in raw DER as UTF8 strings
          nipMatch:
            certDer
              .toString('latin1')
              .match(/\d{10}/g)
              ?.slice(0, 5) ?? null,
          utf8Snippets:
            certDer
              .toString('utf8')
              .replace(/[^ -~]/g, '.')
              .match(/.{4,}/g)
              ?.filter((s: string) => s.length > 6)
              .slice(0, 20) ?? null,
        }
      } catch (fallbackErr: any) {
        certInfo = { error: safeErrorText(certDecodeErr?.message), fallbackError: fallbackErr.message }
      }
    }

    steps.push({
      step: '1b',
      name: 'xml_preview',
      xmlLength: signedXml.length,
      xmlStart: signedXml.substring(0, 300),
      certPemLength: getCertPem().length,
      certKeyLength: getCertKey().length,
      passwordSet: !!getCertPassword(),
      certInfo,
    })

    try {
      const { data: authData } = await ksefHttp.post(`${BASE}/auth/xades-signature`, signedXml, {
        headers: { 'Content-Type': 'application/xml', Accept: 'application/json' },
      })
      steps.push({ step: 2, name: 'xades_submit', ok: true, referenceNumber: authData.referenceNumber })

      // Step 3: Poll status
      const { referenceNumber, authenticationToken } = authData
      let pollResults: any[] = []
      let finalCode = 0
      const deadline = Date.now() + 60000

      while (Date.now() < deadline) {
        await sleep(5000)
        try {
          const { data: st } = await ksefHttp.get(`${BASE}/auth/${referenceNumber}`, {
            headers: { Authorization: `Bearer ${authenticationToken.token}` },
          })
          finalCode = st?.status?.code
          pollResults.push({
            code: finalCode,
            description: st?.status?.description,
            timestamp: new Date().toISOString(),
          })
          if (finalCode !== 100) break
        } catch (pollErr: any) {
          pollResults.push({ error: safeErrorText(pollErr?.message), status: pollErr.response?.status })
          break
        }
      }

      steps.push({ step: 3, name: 'poll_status', ok: finalCode === 200, finalCode, pollResults })

      if (finalCode === 200) {
        // Step 4: Redeem tokens
        try {
          const { data: tokens } = await ksefHttp.post(
            `${BASE}/auth/token/redeem`,
            {},
            {
              headers: { Authorization: `Bearer ${authenticationToken.token}` },
            },
          )

          // Decode JWT
          const jwtPayload = tokens.accessToken.token.split('.')[1]
          const decoded = JSON.parse(Buffer.from(jwtPayload, 'base64url').toString('utf8'))

          steps.push({
            step: 4,
            name: 'redeem_tokens',
            ok: true,
            validUntil: tokens.accessToken.validUntil,
            jwtPayload: decoded,
          })

          // Step 5: Probe Subject1 and Subject2
          const now = new Date()
          const ago = new Date(now)
          ago.setDate(ago.getDate() - 30)
          const dateRange = { dateType: 'PermanentStorage', from: ago.toISOString(), to: now.toISOString() }
          const headers = { Authorization: `Bearer ${tokens.accessToken.token}`, 'Content-Type': 'application/json' }

          for (const subjectType of ['Subject1', 'Subject2']) {
            try {
              const { data: invData } = await ksefHttp.post(
                `${BASE}/invoices/query/metadata`,
                { subjectType, dateRange },
                { headers },
              )
              steps.push({
                step: 5,
                name: `probe_${subjectType}`,
                ok: true,
                httpStatus: 200,
                invoiceCount: invData?.invoices?.length ?? 0,
                hasMore: invData?.hasMore,
              })
            } catch (probeErr: any) {
              steps.push({
                step: 5,
                name: `probe_${subjectType}`,
                ok: false,
                httpStatus: probeErr.response?.status,
                ksefCode: probeErr.response?.data?.exception?.exceptionDetailList?.[0]?.exceptionCode,
                ksefDescription: probeErr.response?.data?.exception?.exceptionDetailList?.[0]?.exceptionDescription,
              })
            }
          }

          // Step 6a: Permissions received by this context from other entities
          // POST /permissions/query/entities/grants — InvoiceRead/InvoiceWrite nadane przez kogoś nam
          try {
            const { data: receivedData } = await ksefHttp.post(
              `${BASE}/permissions/query/entities/grants`,
              { pageSize: 100 },
              { headers },
            )
            // KSeF returns { permissions: [...], hasMore: bool }
            // each item: { grantingEntity: { type, value }, permissionType, grantedAt }
            const received = receivedData?.permissions ?? []
            steps.push({
              step: '6a',
              name: 'received_grants',
              ok: true,
              description: 'Uprawnienia OTRZYMANE przez ten kontekst od innych podmiotów',
              totalCount: received.length,
              hasMore: receivedData?.hasMore,
              permissions: received.map((p: any) => ({
                grantor: p.grantingEntity ?? p.grantor ?? p.subjectIdentifier ?? p,
                permissionType: p.permissionType ?? p.type ?? p.permission,
                grantedAt: p.grantedAt ?? p.createdAt,
              })),
              raw: receivedData,
            })
          } catch (grantsErr: any) {
            steps.push({
              step: '6a',
              name: 'received_grants',
              ok: false,
              httpStatus: grantsErr.response?.status,
              error: safeErrorText(grantsErr?.message),
              raw: grantsErr.response?.data,
            })
          }
        } catch (redeemErr: any) {
          steps.push({
            step: 4,
            name: 'redeem_tokens',
            ok: false,
            error: safeErrorText(redeemErr?.message),
            status: redeemErr.response?.status,
          })
        }
      }
    } catch (xadesErr: any) {
      steps.push({
        step: 2,
        name: 'xades_submit',
        ok: false,
        error: safeErrorText(xadesErr?.message),
        httpStatus: xadesErr.response?.status,
        ksefCode: xadesErr.response?.data?.exception?.exceptionDetailList?.[0]?.exceptionCode,
      })
    }
  } catch (challengeErr: any) {
    steps.push({ step: 1, name: 'challenge', ok: false, error: safeErrorText(challengeErr?.message) })
  }

  return NextResponse.json({ nip, steps }, { status: 200 })
}
