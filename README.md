# Alaya Belmonte Society App

A free, open-source society management app for the **Alaya Belmonte** housing society (Gujarat, India).

Residents apply for maintenance, vehicle stickers, rent agreements and lift usage, and report society issues, from their own phones. The committee reviews and decides. The supervisor issues stickers, and the security guard checks lift permits by scanning a QR code.

- **Zero cost.** Every service runs on a free tier: Google Apps Script, Google Sheets and Drive, Cloudflare Workers and GitHub.
- **Private by design.** Personal data is encrypted *inside* the Google Sheet, and documents are encrypted in Google Drive. Files can only be opened through the app. See [docs/SECURITY.md](docs/SECURITY.md).
- **MIT licence.** No secrets are ever committed to this repository.

## Live app

https://alaya-belmonte-app.alayabelmontes.workers.dev (hosted free on Cloudflare Workers static assets; config in `wrangler.jsonc`). Every change that passes the checks is published automatically, and the Android APK is built on GitHub: see [docs/DEPLOY.md](docs/DEPLOY.md).

## Repository layout

```
app/        Ionic 8 + Angular 20 (standalone) + Capacitor 8: web app, PWA and Android APK
backend/    Google Apps Script API (deployed with clasp) and local tests with Apps Script mocks
docs/       SETUP.md, DEPLOY.md, SECURITY.md, PRIVACY.md, ADMIN-GUIDE.md
.github/    CI (tests, build, dependency audit, secret check), web deploy, Android APK build, Dependabot
```

## Build status by phase

| Phase | Scope | Status |
|---|---|---|
| 1 | Repo, responsive shell, Apps Script + clasp, `setupKeys()`, Sheet tabs | Done |
| 2 | Encryption, Google login, sessions, roles, rate limits, audit log, user approval, transfer admin | Done |
| 3 | Applications, uploads, decisions, approval workflow, emails; automatic resident sign-up, flat picker, input formats, supervisor sticker screen, new look | Done |
| 4 | One-step approval with payment, receipts (PDF / print), lift permit with signed QR, security scanner, detailed emails with links | Done |
| 5 | Complaints with action steps, tracking, rejection reasons and resident feedback; society maintenance dues (monthly or full year) with pending list, receipts and emails | Done |
| 6 | Committee dashboard for each April–March year: applications, complaints (time to resolve, ratings, categories) and maintenance collection (per month, per block), with tooltips and a table view for every chart | Done |
| 7 | Excel export of applications (filtered list) and maintenance; admin full backup as a ZIP (Excel, JSON and documents) | Done |
| 8 | Admin screens: settings in the app, audit log viewer, system status and integrity scan | Done |
| 9 | Migration from the old Google Form: column mapping in the app, dry run, resumable encrypted import with uploads, report, archive | Done |
| 9b | Owner/tenant rates with the full-year discount, residents pay by UPI (QR / UPI app) and report it, approval by the chairman or secretary, office payments, receipts; chairman/secretary choose committee or resident mode; app icons | Done |
| 9c | Submit payment (cash, cheque, transfer, UPI) from Home with approval by the chairman or secretary; owner/tenant asked once, no confirmation step; UPI QR optional (off until a UPI ID is set); email links straight to the payment to approve, input masks (mobile, vehicle number), new dropdowns, modern layout for phones and big screens | Done |
| 10 | Installable web app that opens offline with an update prompt, Android APK with native Google sign-in, security headers, automatic Cloudflare deploys, app version on the Account page, docs | Done |

## Quick start for developers

```bash
cd app && npm ci && npm start
```

Open http://localhost:4200. In development, the login page has a **layout preview** that shows the screens for each role without a backend. It is not included in production builds.

```bash
cd app && npm run test:ci
```

```bash
cd backend && npm ci && npm test
```

The full setup with Google, Apps Script and deployment is in [docs/SETUP.md](docs/SETUP.md).

## Layout

- **Laptop/desktop** (screen at least 1200 px wide, with a mouse or trackpad): a sidebar menu.
- **Phones and all tablets**: bottom tabs. Items that do not fit go under **More**.

## Contact

Society account: **alayabelmontes@gmail.com** (owner of the Google, GitHub and Cloudflare accounts used by this app).

## Open-source libraries used in the app

Besides Angular, Ionic and Capacitor (MIT): pdf.js (Apache-2.0) to show PDFs, jsPDF (MIT) for receipt PDFs, qrcode (MIT) to draw permit QR codes, jsQR (Apache-2.0) to read them where the phone has no built-in reader, fflate (MIT) to write Excel files and backup ZIPs, browser-image-compression (MIT), @capgo/capacitor-social-login (MPL-2.0, Google sign-in in the Android app) and CryptoJS (MIT, backend).

## Licence

[MIT](LICENSE)
