# v0-twoja-super-ksiegowa

This is a [Next.js](https://nextjs.org) project bootstrapped with [v0](https://v0.app).

## Built with v0

This repository is linked to a [v0](https://v0.app) project. You can continue developing by visiting the link below -- start new chats to make changes, and v0 will push commits directly to this repo. Every merge to `main` will automatically deploy.

[Continue working on v0 →](https://v0.app/chat/projects/prj_kCdvPw0lbnEPNRc58UZjWc7AQYoX)

## Domena

Aplikacja działa pod adresem **https://mojasuperksiegowa.pl** (DNS w GoDaddy: rekordy A `@` → 216.150.1.1 i 216.150.16.1, CNAME `www` → Vercel).
Stara domena `twojasuperksiegowa.pl` zostaje w projekcie Vercel i przekierowuje 301 na nową (poza `/api/*`, żeby webhooki działały pod oboma adresami).
Przekierowanie włącza zmienna `OLD_DOMAIN_REDIRECT=1`, a adres w linkach i e-mailach bierze się z `NEXT_PUBLIC_APP_URL`.

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

## Environment Variables

### KSeF Integration (Token Encryption)

The KSeF integration requires a secure encryption key for storing authentication tokens:

**`KSEF_ENCRYPTION_KEY`** (Required for production)
- 32-byte encryption key for AES-256-GCM
- Format: Hexadecimal string (64 characters) or raw UTF-8 string (32 bytes)
- Generated automatically on setup
- Used to encrypt/decrypt KSeF API tokens before storage
- Example: `7f5768fb5c1283465dbc17559c2d8f055654bb841959949dc63c415bfa6749fe`

**How to generate a new key:**
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

If this variable is missing, the application will fail when attempting to save KSeF tokens with a clear error message pointing to this configuration.

## Learn More

To learn more, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.
- [v0 Documentation](https://v0.app/docs) - learn about v0 and how to use it.

<a href="https://v0.app/chat/api/kiro/clone/Blazej28/v0-twoja-super-ksiegowa" alt="Open in Kiro"><img src="https://pdgvvgmkdvyeydso.public.blob.vercel-storage.com/open%20in%20kiro.svg?sanitize=true" /></a>
