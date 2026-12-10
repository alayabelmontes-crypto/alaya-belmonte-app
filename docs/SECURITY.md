# Security

This document explains, honestly, what the app protects against and what it does not.

## Reporting a problem

If you find a security problem, do **not** open a public GitHub issue. Email the society account, **alayabelmontes@gmail.com**, with the details. You can also use GitHub's **Report a vulnerability** button (Security tab) on the repository.

## How data is stored

| Where | What is in plain text | What is encrypted |
|---|---|---|
| Google Sheet (private, shared with nobody) | Application number, type, dates, decisions and statuses, key version, and blind indexes (keyed hashes) of emails and flat numbers | Names, emails, mobile numbers, flat numbers, every form field, remarks, feedback and audit details |
| Google Drive folder (private) | Nothing useful: each file is named `<random id>.bin` | The file bytes, encrypted with the same AES + MAC scheme. The original file name is encrypted in the Sheet |
| Script Properties (Apps Script project settings) | **The keys** | — |
| Your phone or browser | The session token (sessionStorage on the web, app storage on Android) | The service worker keeps only the app's own files for offline use, never API answers or personal data. The Android app turns off cloud backup of its storage. |

## Encryption design

- **Algorithm:** AES-256-CBC with a random 16-byte IV, followed by HMAC-SHA256 over `version|iv|ciphertext` (encrypt-then-MAC). The MAC is checked with a constant-time comparison **before** anything is decrypted. The format is `v1:<iv>:<ciphertext>:<mac>`.
- **Libraries:** AES comes from CryptoJS 4.2.0 (MIT), bundled in `backend/lib_cryptojs.gs`. HMAC uses Google's `Utilities.computeHmacSha256Signature`. CI checks the output against Node.js's own AES and HMAC.
- **Random numbers:** Apps Script has no direct secure random function, so IVs and keys are made by hashing `Utilities.getUuid()` values (random version 4 UUIDs) with SHA-256. CryptoJS's own random generator is never used.
- **Blind indexes:** HMAC-SHA256 of the lower-cased email or flat number with `INDEX_KEY`. They let the server find "this user's rows" without storing the email. Without the key, they reveal nothing.
- **Row MACs:** each row in Users and Applications carries an HMAC over all its columns. If someone edits a cell by hand in the Sheet (for example, changing a role to `admin`, or copying another person's encrypted profile into their own row), the server detects it. It refuses the row and writes a `tamper` entry to the audit log.
- **Keys:** six random 256-bit keys, stored only in Script Properties:

  | Key | Used for |
  |---|---|
  | `ENC_KEY_vN`, `MAC_KEY_vN` | Encryption and MAC, by key version |
  | `INDEX_KEY` | Blind indexes |
  | `SESSION_KEY` | Session tokens |
  | `PERMIT_KEY` | Lift permit QR signatures |
  | `FILE_TOKEN_KEY` | One-time download tokens |

  `setupKeys()` refuses to overwrite existing keys.

## Documents and photos

- **Upload checks (server):** allowed types are JPEG, PNG, WebP and PDF; the real file signature (magic bytes) must match the type; photos must be 300 KB or less (the app compresses them first), PDFs 2 MB or less; at most 3 files per application and the per-field limits from `form-config.json`; at most 10 uploads per hour per person.
- **Staging:** a file is first stored for the person who uploaded it and is attached to an application only when that same person submits it. Files never submitted are deleted after one day.
- **Storage:** the bytes are encrypted before they reach Drive. Opening the Drive folder shows only `v1:...` text. Nothing is ever shared from Drive and no public link is ever made.
- **Integrity:** the Files row repeats its application number, owner and Drive file inside its encrypted part, and a SHA-256 of the original bytes is kept. A file moved to another application in the Sheet, or bytes changed in Drive, are refused and logged as `tamper`.
- **Opening a document:** the app asks for a one-time token (`getFileToken`). Residents get tokens only for their own applications; chairman, secretary and admin for all; supervisor and security never. The token is signed with `FILE_TOKEN_KEY`, is valid for 2 minutes, works only for the person it was made for, and can be used once. `downloadFile` checks the permission again, decrypts, and writes `download_file` to the audit log.
- **In the app:** photos are shown from a `blob:` address that is revoked when the viewer closes. PDFs are drawn page by page with pdf.js (Apache-2.0), with no scripting, so the document is never saved to the phone.
- **Retention:** a daily job (created automatically on the first upload) deletes the files of closed applications after `photoRetentionDays` (365 by default) and marks them deleted.

## Emails

Every email links straight to the application in the app; opening it still needs Google sign-in and the same permission checks. Documents are never attached or linked outside the app.

With the setting `detailedEmails` = `true` (the default, chosen by the society):

- **Chairman and secretary** get every detail of a new application (applicant name, flat, mobile, email and all form fields, but not the documents) and the outcome once it is decided.
- **Applicant** gets, on approval, the same details as the receipt (for a vehicle sticker: only the vehicle) and the payment received. On rejection, the committee's reason.
- **Supervisor** gets the flat and vehicle details of each approved sticker.

Email is not encrypted end to end and stays in the recipients' mailboxes, so this personal data leaves the encrypted store. Committee members should protect their Gmail accounts (2-Step Verification). Turn off **Detailed emails** (Admin → Settings) to send only the application number, type, status and link.

## Maintenance dues

The **Dues** tab keeps, in plain text, the payment number, year, flat number, plan, months, amount, status and dates, so the committee can see at a glance which flats are pending. These are society accounts, not personal details, and the Sheet is shared with nobody. The payment mode, reference, private notes, who recorded it and any void reason are encrypted. Every row has a MAC, so an edited row is left out of the totals and reported as failing its integrity check. Entries are never deleted: a wrong one is marked Void with a reason. Residents can open only their own flat's payments; void entries and notes are shown only to the committee, and a receipt exists only once a payment is approved. Recording, voiding, reporting and reviewing are written to the audit log.

**Payments reported by residents.** There is no payment gateway: residents report a payment they made (cash or cheque at the office, a bank transfer, or UPI to the society's own UPI ID when one is set) with a reference and/or a photo or screenshot. Such a payment is **Pending** and counts for nothing until the chairman or secretary approves it after checking the society's account or cash book. The server works out the amount from the resident's owner/tenant rate; the app cannot send an amount. Owner/tenant is what the resident said; it is not checked by the app, so the admin should correct it in **Admin → Users** if it is wrong, and the reviewer sees it on every payment. Only the chairman and secretary may record, approve, reject or void payments (not the admin), and nobody may approve their own payment. Payment screenshots are stored encrypted like application documents, can be opened only by the committee and the residents of that flat, and are deleted by the nightly clean-up once the payment is reviewed and older than the retention period. The UPI ID is a public payment address, not a secret.

## Complaints

Action steps, the committee's notes, rejection reasons and the resident's feedback are stored encrypted with the application. The resident sees every step and the reason for a rejection; only the resident who reported a complaint can give feedback on it.

## Dashboard

The dashboard API returns totals only: counts by month, type, status, complaint category and block, and amounts collected. It never returns names, contact details, applicants' flats or form text. Complaint categories and ratings are read from the encrypted payload on the server. Rows that fail their integrity check are left out and counted. The totals are kept in the Apps Script cache for up to 5 minutes. Only the chairman, secretary and admin can open the dashboard.

## Exports and backups

Excel files and backups are built in the browser from data the server sends, and are saved only on the device that downloads them. Nothing is stored in Drive or sent elsewhere.

- **Committee Excel** (chairman, secretary, admin): the same details the committee already sees in the app. Each export is written to the audit log.
- **Admin backup** (admin only): every record decrypted, plus the documents. The admin confirms a warning first. Each backup, and each batch of documents, is written to the audit log. Documents are checked against their checksum; a document that fails is left out and listed in `documents/NOT-INCLUDED.txt`.
- **Never exported:** the encryption keys and the Script Properties.
- **Text cells:** Excel cells are written as text, never formulas, so a value such as `=HYPERLINK(...)` typed into a form cannot run when the file is opened.
- **Rate limit:** exports have their own limit of 400 calls per hour per user.

Anyone holding a backup file can read it. Store it encrypted (for example BitLocker or FileVault, or a password-protected 7-Zip archive), and delete old copies.

## Admin screens

Only the admin can open **Settings**, **Audit log**, **System status** and the **Integrity scan**; the server checks the role on every call.

- **Settings:** each value is checked on the server against a fixed list of keys and ranges (an unknown key or a bad value rejects the whole change, and nothing is written). Every change is in the audit log with the old and new value.
- **Audit log:** the details of each entry are stored encrypted and decrypted only for the admin. The log can be read, never edited or deleted from the app.
- **System status:** reports whether the keys exist, the key version and when the key backup was made, never a key value or a Script Property value.
- **Integrity scan:** verifies each row's MAC (or its encrypted check for documents) and reports only the tab, row number and application number of rows that fail. Each scan is written to the audit log.

## Migration from the old Google Form

- Only the admin can run it. The app reads the old sheet with the script owner's access; nothing is written to the old sheet until the admin types `ARCHIVE`.
- Analysing returns only column headings and the values of the column that names the application type, never personal data.
- Imported rows are encrypted exactly like new applications; uploads are re-encrypted into the private folder and checked (type, file signature, 10 MB limit).
- The **Migration** tab in the data Sheet records each old row only as a keyed hash of its content (so a row is never imported twice), its tab and row number, the result and a reason. It never holds the row's content.
- The old sheet and the old Form uploads are **not encrypted**. After checking the import, archive the sheet, move the copied uploads to the trash (option in the app), stop the form, and later delete the archived sheet once it is no longer needed.
- Every analyse, plan change, dry run, import batch and the archive are written to the audit log.

## Lift permits

An approved lift application gets a permit. The receipt shows a QR code with `ABP1.<application number>.<signature>`, where the signature is HMAC-SHA256 with `PERMIT_KEY` over the application number and shifting date. The guard's check (`verifyPermit`, security and admin only) reads the application itself, so a copied, edited or old permit is refused: a changed code is "not valid", a re-opened or rejected application is "cancelled", and another date is "not today". The guard sees only the flat, date, time slot, direction and items, never names or phone numbers. Every check is written to the audit log.

## Sign-in and sessions

- The app uses Google Sign-In. The server checks every Google ID token with Google's `tokeninfo` endpoint (sent by POST, so the token is not in a URL). It requires the right `aud` (our client ID), `iss`, `exp` and `email_verified`.
- The server then issues its own session token, valid for 12 hours and signed with `SESSION_KEY`. On **every** call it checks:
  - the signature and expiry
  - that the user's current `session_version` and role still match the token
  - the user's status
  - the row's integrity
- **Ending sessions:** sign-out, a role change, blocking a user, and "Sign out on all devices" all increase `session_version`. This immediately ends every session of that user, on every device.
- **Permissions:** the server enforces them. The app only hides screens. Each API action declares the statuses and roles allowed (`actionTable_()` in `backend/api.gs`). A test runs every action as every role and checks the result.
- **Pending and blocked users:**
  - Residents are approved automatically after they enter a valid name, mobile number and flat (unless `autoApproveResidents` is `false`). Committee, supervisor and security roles are only ever given by the admin.
  - The supervisor role sees only approved vehicle stickers (flat, vehicle and sticker status) and cannot open applications or documents.
  - A pending user can only call `me`, `logout` and `registerProfile`.
  - A blocked user can only call `me` and `logout`.
- **"Test as role" (admins only):** lets an admin see the app as another role. It can only *lower* an admin's own access, and it is recorded in the audit log.
- **Resident mode (chairman and secretary only):** after sign-in they choose committee work or acting as a resident of their own flat. The session token then carries the resident role, so every committee action is refused until they switch back. It is recorded in the audit log and only possible with a flat linked to their account.
- **Rate limits:**
  - 60 API calls per minute per user
  - 5 sign-ins per 10 minutes per account
  - 300 sign-ins per 10 minutes for the whole society
  - 10 uploads per hour per user
- **Errors:** the app only ever receives generic messages. Details stay in the Apps Script logs, and stack traces are never returned.
- **Formula injection:** every value written to the Sheet that starts with `= + - @` (or a tab or carriage return) gets a `'` prefix. All columns are formatted as plain text.

## Web app and Android app

- **Security headers** (`app/public/_headers`): a strict Content-Security-Policy allows only the app itself, the Apps Script API and Google sign-in; no framing by other sites; HTTPS only (HSTS); camera only for the app itself. Details in `docs/DEPLOY.md`.
- **Service worker:** caches only the app's own files (HTML, scripts, styles, icons). API answers, personal data, documents and receipts are never cached.
- **Android app:** HTTPS only (no plain HTTP), cloud backup of app storage turned off, signed with the society's own key (kept offline; only its encoded copy is a GitHub secret). Google sign-in uses Android's account picker and the same server-side token check as the web.
- **Deploy secrets** (Cloudflare token, Android signing key) live only in GitHub repository secrets, never in the repository.

## What this protects against

- Someone who **opens the Sheet or the Drive folder**, for example because it was shared by accident, a laptop was left signed in, or a copy was downloaded. They see only ciphertext and keyed hashes.
- **Manual edits** in the Sheet: they are detected and refused.
- A user trying to **see or change other people's data** through the API: refused on the server.
- **Stolen session tokens:** they expire after 12 hours and can be ended at once by the admin.

## What this does NOT protect against

- **Google itself.** The data and keys are on Google's servers.
- **Anyone who controls the owner Google account** (the account that owns the Apps Script project). That account can read Script Properties, and so the keys. Protect it with:
  - a long, unique password
  - **2-Step Verification**
  - printed **backup codes** kept in a safe place
  - no shared logins
- **A permit shown on the right day by someone else:** the QR code proves the committee approved that flat's shifting on that date, not who is holding the phone.
- **Someone claiming a flat that is not theirs.** Residents are approved automatically (setting `autoApproveResidents`), so any Google account can sign up as a resident of any flat. A resident only ever sees their own applications, and every application is still decided by the committee, but the admin should review new residents and block wrong ones. Set `autoApproveResidents` to `false` to go back to manual approval.
- **A signed-in committee member's phone** in someone else's hands while the session is still valid.
- **Excel exports** *(Phase 7)*: they are not encrypted. The app warns, and every export is logged.

## Key backup (do this right after setup)

**If the keys are lost, the encrypted data is lost permanently. Nobody, including Google, can recover it.**

1. In the Apps Script editor, run **`exportKeyBackup()`**. The keys appear **once** in the execution log, with a fingerprint for each.
2. Copy them into a password manager, or print the page and keep it sealed with the society's records.
3. Do not screenshot, email or chat the keys.
4. To see them again later, run `exportKeyBackupAgain()`. That deliberate second step exists so nobody shows them by accident.

The execution log is visible only to the owner account, which can already read Script Properties.

**To restore:** add each name and value in **Project Settings → Script properties**. Then run `checkSetup()` and compare the fingerprints with the backup.

## Key rotation

1. Run `prepareKeyRotation()`. It creates `ENC_KEY_v2` and `MAC_KEY_v2`; it never overwrites existing keys.
2. Run `rotateKeys()`. New writes use the new keys immediately. All existing rows are re-encrypted in batches. If the 6-minute limit is reached, it schedules itself to continue a minute later. Rows that fail their integrity check are skipped and reported, never re-signed.
3. Run `rotationStatus()` to confirm every row is on the new version.
4. Run `exportKeyBackupAgain()` and store the new keys offline.
5. Optional: after confirming, delete the old `ENC_KEY_v1` and `MAC_KEY_v1` from Script Properties.

`INDEX_KEY`, `PERMIT_KEY` and `FILE_TOKEN_KEY` are not rotated by `rotateKeys()`. Changing `INDEX_KEY` would make every user unfindable.

`SESSION_KEY` can be replaced by hand in Script Properties at any time. The only effect is that everyone has to sign in again.

## Changing the owner account later

The owner account cannot be changed from inside the app: Google requires the new owner to accept a transfer. The simple path is:

1. Use the temporary account only for testing, with dummy data.
2. Run a fresh setup on the society account (`docs/SETUP.md`).

The **admin** login, however, can be changed in one click: **Users → Transfer admin**.
