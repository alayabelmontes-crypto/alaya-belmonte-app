# Setup guide

This guide sets up the app from nothing. Everything is free. Do every step while signed in as the **society Google account, `alayabelmontes@gmail.com`**, never a personal account. The account that runs `setupAll` becomes the owner of the data and the first admin of the app.

> This guide grows with each build phase. Steps marked *(Phase N)* are needed only once that phase is delivered.

## 1. Society accounts

1. Create the society Gmail account.
2. Turn on **2-Step Verification** (myaccount.google.com → Security). Print the **backup codes** and keep them with the committee's sealed records.
3. Create a **GitHub** account with the same email. Later, create a **Cloudflare** account with it too *(Phase 10)*.

Anyone who controls the society Google account can read the encryption keys. Protect it. See `docs/SECURITY.md`.

## 2. Tools on the developer's computer

- Node.js 22 or newer: https://nodejs.org
- Git

```bash
git clone https://github.com/<society-github-account>/alaya-belmonte-app.git
```

## 3. Backend: Apps Script project

1. Open https://script.google.com/home/usersettings and turn **Google Apps Script API** on.
2. Open https://script.google.com, click **New project**, and name it `Alaya Belmonte API`. This creates a **standalone** project (not bound to a Sheet).
3. In the project, open **Project Settings** (gear icon) and copy the **Script ID**.
4. Install the tools and log in to clasp:

   ```bash
   cd backend
   ```

   ```bash
   npm ci
   ```

   ```bash
   npx clasp login
   ```

   A browser opens. Choose the **society account**. clasp stores its login in `~/.clasprc.json` in your home folder, outside the repository. Never copy that file into the repo.

5. Point clasp at the project. `.clasp.json` is git-ignored.

   ```bash
   cp .clasp.json.example .clasp.json
   ```

   Edit `.clasp.json` and replace `PASTE_YOUR_SCRIPT_ID_HERE` with the Script ID.

6. Upload the code. Only `*.gs` files and `appsscript.json` are pushed; run `npx clasp status` to see the list.

   ```bash
   npx clasp push
   ```

7. Open the project in the Apps Script editor. Choose **setup.gs**, select the function **`setupAll`**, and click **Run**. Google asks you to allow these permissions:

   | Permission | Why |
   |---|---|
   | Google Sheets | Read and write the private data Sheet |
   | Google Drive | Store encrypted files in the private folder, and read old uploads during migration |
   | Connect to an external service | Verify Google sign-in tokens |
   | Send email as you | Status emails to residents (about 100 per day on a free account) |
   | Run when you are not present | The daily clean-up trigger |

   Google may say "Google hasn't verified this app". That is expected for your own script: click **Advanced → Go to Alaya Belmonte API**.

   `setupAll` does the following:
   - creates six random 256-bit keys in **Script Properties** (only if none exist; it refuses to overwrite keys)
   - creates the private spreadsheet **"Alaya Belmonte - Data (PRIVATE - do not share)"** with the tabs Applications, Users, Files, Permits, AuditLog and Settings
   - creates the private Drive folder **"Alaya Belmonte - Files (PRIVATE - do not share)"**
   - checks that neither the Sheet nor the folder is shared
   - records **the account running it** as the first admin (Script Property `FIRST_ADMIN_EMAIL`). When that account first signs in to the app, it becomes admin automatically. This only works while the society has no admin yet. To use a different account, change `FIRST_ADMIN_EMAIL` in Project Settings → Script properties before it signs in.

   It is safe to run again. It never overwrites keys, data, changed settings or `FIRST_ADMIN_EMAIL`.

8. Run **`checkSetup`**. The log shows what is present, a short fingerprint of each key, and the first admin email. Key values are never printed.

9. Run **`runAllTests`**. It checks encryption, tamper detection, blind indexes, session tokens and permit signatures with your real keys. It reads no data and writes nothing. The log must say `0 failed`.

10. **Back up the keys now.** Run **`exportKeyBackup`**. The keys appear once in the execution log. Copy them into a password manager, or print and seal them. See `docs/SECURITY.md`. **If the keys are lost, the encrypted data is lost permanently.**

**Never share the spreadsheet or the folder** with anyone, including committee members. Everyone uses the app.

## 4. Google sign-in client ID

1. Open https://console.cloud.google.com and create a project named `alaya-belmonte` (free; no billing account needed).
2. **APIs & Services → OAuth consent screen**: choose **External**, set the app name to "Alaya Belmonte", and use the society email as the support email. Add only the scopes `openid`, `email` and `profile`. Then **Publish app**. These basic scopes do not need Google verification.
3. **Credentials → Create credentials → OAuth client ID → Web application**.
   - Authorised JavaScript origins: `http://localhost:4200`, and the app address `https://alaya-belmonte-app.alayabelmontes.workers.dev`.
4. Copy the **Client ID**. It is public, not a secret. Put it in two places:
   - Apps Script **Project Settings → Script properties**: add `OAUTH_CLIENT_ID`.
   - `app/src/environments/environment.ts` and `environment.development.ts`: set `googleClientId`.

## 5. Deploy the API

```bash
npx clasp deploy --description "Alaya Belmonte API"
```

The output shows a deployment ID. The API address is:

```
https://script.google.com/macros/s/<deployment-id>/exec
```

The manifest (`appsscript.json`) sets **Execute as: Me** and **Who has access: Anyone**. Anyone can reach the address; all protection comes from the session token checks inside the API (Phase 2).

The first time, open **Deploy → Manage deployments** in the editor and check that it says *Execute as: Me* and *Who has access: Anyone*.

Test it:

```bash
curl -sL -H 'Content-Type: text/plain' -d '{"action":"ping"}' 'https://script.google.com/macros/s/<deployment-id>/exec'
```

The expected answer is `{"ok":true,"data":{"pong":true,"apiVersion":"1"}}`.

To publish new code **without changing the address**, push, then redeploy the same deployment:

```bash
npx clasp push
```

```bash
npx clasp redeploy <deployment-id> --description "update"
```

Put the `/exec` address in `apiUrl` in both `app/src/environments/environment*.ts` files. The address is public, not a secret.

## 6. First sign-in and adding people

1. Open the app and sign in with the account that ran `setupAll`. You are now the **admin**.
2. **Users** screen (**Admin → Users**):
   - **Residents need no approval.** A resident signs in with Google, enters name, mobile and flat once (the flat is picked from a searchable list of blocks A, B, C, floors 1-14, flats 01-04, for example A-101 … C-1404), and can use the app at once. Check new residents now and then under **Users**; correct a wrong flat or **Block** the account if someone claimed a flat that is not theirs.
   - **To require approval again:** under **Admin → Settings** turn off **Approve new residents automatically**. New sign-ups then appear under **Waiting** and you open one, check the flat and tap **Approve**.
   - **Add user by email:** pre-approve someone with a role (for example the security guard's or chairman's Gmail) before they ever sign in.
   - **Transfer admin:** make another Google account an admin in one step, for example the society account. You can choose to remove your own access at the same time.
3. **Account → Test as role:** while you are the only user, see the app as a resident, chairman, secretary, supervisor or security guard. Switch back to **Admin** when done.
4. **To test applications as a resident with the admin account:** first give your own account a flat number (**Users** → your name → **Flat** → **Save**; an admin may change only their own flat number, nothing else). Then **Test as role → Resident**, apply from **Home**, switch to **Chairman** or **Admin** and decide on it under **Applications**.
5. **Supervisor:** add the supervisor's Gmail with the role **Supervisor**. They see only the **Stickers** screen: approved vehicle stickers with flat number, vehicle number, type, make and colour (no names, phone numbers or documents). They mark each sticker as issued.
6. **Security guard:** add the guard's Gmail with the role **Security**. They see only **Check permit**: scan the QR code on a resident's lift permit (phone or paper) or type the application number.
7. **Approving:** the chairman or the secretary opens an application and taps **Approve** or **Reject**. One approval is final (setting `approvalRule` = `ANY`; `BOTH` needs both). If a fee or deposit is due, the Approve dialog asks for the amount received, how it was paid and an optional reference; it then appears on the applicant's receipt. **Re-open** puts a decided application back to Pending (a lift permit stops working until it is approved again).
8. **Settings** (admin: **Admin → Settings**). Change them in the app, not in the Sheet; the app checks every value and writes each change to the audit log.
   - **Who must approve:** *Chairman or secretary* (one approval is final) or *Both*.
   - **Approve new residents automatically:** on by default; when off, you approve each sign-up under **Users**.
   - **Lift deposit:** in rupees, `3000` by default. `0` means no deposit.
   - **Maintenance per month: owner / tenant:** in rupees, `3000` and `3500` by default. Which one a flat pays depends on the owner/tenant choice (see item 10).
   - **Months free for paying the full year at once:** `1` by default, so the full year costs 11 months (owner ₹33,000, tenant ₹38,500). `0` means no discount. The screen shows the resulting yearly prices.
   - **Society UPI ID** and **Payee name:** the society bank account's UPI ID (for example `alayabelmonte@okaxis`; ask the bank or open the bank's UPI app) and the name residents see in their UPI app. A UPI ID is not secret. Empty UPI ID = online payment off; residents can still report a bank transfer. Earlier `maintenanceMonthly` / `maintenanceYearly` rows in the Settings tab are no longer used and can be deleted.
   - **Keep documents for (days):** 30 to 3650 (default 365). Lowering it asks you to confirm, because older documents of closed applications are deleted at the next nightly clean-up.
   - **Largest PDF:** 1 or 2 MB.
   - **Detailed emails:** on (default) sends application details by email (see SECURITY.md, Emails); off sends only the number, type and status.
   - **App address used in emails:** empty = the default address; otherwise it must start with `https://`.
   - The values are stored in the **Settings** tab of the Sheet. If it still has a `liftPaymentRequired` row from an earlier version, you can delete it; it is no longer used.
9. **Complaints:** the chairman or secretary opens a complaint and uses **Add action step** (for example "Plumber called"; it moves to *In progress*), **Mark resolved** or **Reject**. Each step needs a short note, which the resident sees in the app and by email; a rejection must give a reason. After *Resolved* the resident confirms it (with 1 to 5 stars) or says it is not solved, which reopens it and emails the chairman and secretary. **Reopen** is also available to the committee. Home shows the number of open complaints.
10. **Maintenance:** the **Maintenance** screen (chairman, secretary, admin) shows every flat's 12 months for the year (April to March) and which flats are pending; filter by block, month or flat. The **Dues** tab in the Sheet is created automatically the first time it is used.
    - **Owner or tenant:** each resident chooses it when signing up, on their **Maintenance** screen, or on the pay screen. It sets the rate. The chairman and secretary get an email with a link; the chairman, secretary or admin confirms it once under **Maintenance → To confirm** (they can correct it). A payment sent before that uses the resident's choice, and approving the payment confirms it too. Nobody confirms their own.
    - **Paying online (residents):** **Pay now** on Home (or on the **Maintenance** screen) opens the pay screen straight away. Choose months (or the full year at the discounted price, when nothing of the year is paid yet), then pay the exact amount: on the phone, **Pay with a UPI app** opens GPay / PhonePe / Paytm / BHIM with the amount filled in; from another phone, scan the QR code. Then choose UPI or bank transfer, enter the reference (12-digit UTR) and/or add a screenshot and tap **send**. No payment gateway and no fees: the money goes straight to the society account, and the app only records the report.
    - **Already paid (residents):** **Already paid?** on Home or the **Maintenance** screen is for a payment made earlier: cash or cheque given at the society office, or a transfer. Choose the months, how it was paid (UPI, bank transfer, cash or cheque), the receipt or cheque number and/or a photo of the receipt, and send it. It waits for approval like an online payment.
    - **Approving (chairman and secretary only):** each reported payment is emailed to the chairman and secretary with a link that opens that payment directly (after signing in; in resident mode they are asked to switch). **Maintenance → To confirm** lists each one with the reference and the screenshot. Check that the amount reached the society's bank or UPI account (or the cash book), then **Approve** (the months count as paid and the resident gets the receipt by email and in the app) or **Reject** with a reason (the resident sees it and can report again). Home shows how many are waiting. Nobody approves their own payment; the admin sees the list but cannot approve.
    - **Cash or cheque at the office:** the chairman or secretary uses **Record payment** (the + button, or on a flat's page): flat, owner or tenant (filled from the confirmed choice), **Monthly** (pick the months) or **Full year**, amount (filled from the rate, can be changed), how it was paid, reference, date and private notes. It counts at once.
    - A month cannot be paid twice, and months waiting for confirmation cannot be recorded again until that payment is approved or rejected. A wrong entry is **voided** with a reason, never deleted; its months become pending again. Residents see their own flat under **Maintenance** and on Home, and download a receipt (PDF / print) for every approved payment.
11. **Dashboard** (chairman, secretary, admin): totals for one April–March year. It shows applications received, waiting, approved and rejected; complaints open, the average days to resolve and the residents' average rating; and maintenance collected, the collection rate and flats pending. Charts show each month, type, complaint category and block. Every chart has a **Table** button, and tapping a number opens the matching list. Figures are kept for up to 5 minutes to save Apps Script time. **Refresh** (or pull down) gets the latest.
12. **Excel:** on **Applications**, the **Excel** button downloads every application that matches the current filters (all pages). The file has one sheet with the main details of each, then one sheet per type with all form fields; complaints include the action steps and rating. On **Maintenance**, **Excel** downloads the year: every flat's 12 months and every payment, including void entries.
13. **Backup** (admin, under **Admin → Backup**): downloads one ZIP with `backup.xlsx` (users, applications, maintenance payments, audit log), the same data as JSON, and, if ticked, every document and photo still kept. Make one every month or so and keep it on an encrypted drive. It never contains the encryption keys; keep the key backup separately. A backup with many documents takes a few minutes; keep the screen open.
14. The daily clean-up job for old documents (`runRetention`) creates its own trigger the first time someone uploads a file. You can see it under **Triggers** in the Apps Script editor, and its last run under **Admin → System status**.
15. **Chairman and secretary who live in the society:** give their account a flat number (**Users** → their name → **Flat**). After signing in they choose **As Chairman / Secretary** (committee work) or **As resident of (their flat)** (pay their own maintenance, apply for permits, raise complaints). **Account → Switch** changes it any time. Resident mode only lowers what they can do.
16. **App icon:** the "AB" icon in `app/resources/` is drawn by `node scripts/gen-icons.js` into the favicon, the home-screen (PWA) icons and the Android launcher icon sources. To use a real society logo later, replace the three SVG files in `app/resources/` (same 512 × 512 size; keep the mark inside the middle 60 % for the maskable and foreground versions) and run the script again.
17. **Admin** (admin only; one item in the menu, under **More** on a phone) holds **Users**, **Settings**, **Audit log**, **System status**, **Backup** and **Move from the old form**.
   - **Audit log:** every sign-in, view, decision, payment, export and settings change, newest first, 50 per page. Filter by action, result, application number, the email of the person who did it, and dates. Tap an entry for its details (for a settings change: old → new value).
   - **System status:** checks that the keys are in place, the Sheet and the documents folder are private, the Sheet tabs have the expected columns, the nightly clean-up runs, and shows the emails left today, sign-ups waiting, and when the last backup was made. Problems are listed first, and the Admin screen shows how many there are.
   - **Integrity scan** (on System status): checks every row of Users, Applications, Maintenance and Documents for changes made outside the app. Rows that fail are listed by tab and row number (never their content); restore them from the Sheet's version history (**File → Version history**).

18. **Move from the old Google Form** (admin, **Admin → Move from the old form**; do it once, from a phone or laptop):
   1. **Old sheet:** paste the link of the Google Sheet that holds the old form's responses (tabs such as *Maintenance*, *Vehicle Sticker and Rent Agreement Applications*, *Lift Usage Applications*, *Society Issues*). It must be owned by, or shared with, the account that runs the app (the society account). **Analyse** reads only the column headings and suggests a plan.
   2. **Check the columns:** for each tab, check what it holds (a tab with several types uses the column that names the type) and which field each column fills. Every tab needs the **Timestamp** and **Flat number** columns. Columns you do not place are kept as **Old form answers** and shown on the application. *Reports* and *Settings* tabs are skipped. Choose the **status when the old sheet has none**: *Approved* for old applications that were all handled, so they do not appear as waiting. Decide whether old approved stickers were already given out. **Save plan.**
   3. **Dry run:** lists how many rows are ready and which rows need fixing (by tab and row number, for example a flat number that is not one of the society's flats or a missing date). Fix them in the old sheet, or import now and fix later.
   4. **Import:** imports in batches of about 40 seconds; keep the screen open (you can stop and continue later). Each old row becomes an encrypted application with its original date. Uploads (photos and PDFs up to 10 MB) are copied from Drive, encrypted, into the private folder; other file types and larger files are listed and left out. No emails are sent, and old lift permits get no QR code. A resident sees their old applications after signing in with the same email they used on the old form. Running the import again never imports a row twice and picks up corrected rows.
   5. **Archive:** after checking the imported applications, type `ARCHIVE`: the old spreadsheet is renamed *ARCHIVED …* and every tab is protected. Nothing is deleted. Optionally, the old uploads that were copied are moved to the Drive trash (restorable for 30 days). Then, in Google Forms, turn off **Accepting responses** for the old form.
   - For a very large sheet you can also run `migrateNow` in the Apps Script editor (about 5 minutes per run; run it again until the log says *Done*). It uses the plan saved in the app.
   - The retention period for imported documents starts on the day of the import.

## 7. Run the app locally

```bash
cd app
```

```bash
npm ci
```

```bash
npm start
```

Open http://localhost:4200.

## 8. GitHub repository settings

In the repository, open **Settings → Code security** and turn on:

- **Secret scanning** and **Push protection**
- **Dependabot alerts** and **Dependabot security updates** (the version updates are configured in `.github/dependabot.yml`)

## Free-tier limits that matter

| Service | Limit (free Google account) | Effect on this app |
|---|---|---|
| Apps Script execution time | 6 minutes per run | Long jobs (key rotation, migration, retention) work in resumable batches |
| Apps Script triggers | 90 minutes per day in total | The daily retention job is short |
| Simultaneous executions | 30 at a time | Enough for a single society |
| URL Fetch | 20,000 calls per day | One call per login (token check) |
| Email (MailApp) | about 100 recipients per day | Per application: one email to the chairman and secretary when it is submitted (2 recipients), one to the applicant per final-status change, one to the chairman and secretary when it is decided (2), and one to the supervisor per approved sticker. That is about 5 to 6 recipients per application, so roughly 15 applications a day. A complaint also emails the resident at each status change (not for every action step) and the chairman and secretary if the resident says it is not solved. Each maintenance payment emails the flat's registered residents (usually 1 or 2). On a busy collection day record payments over two days, or the extra receipt emails are skipped (the payment is still saved and visible in the app). If the daily limit is used up, the change is still saved and the email is skipped (the applicant's email is retried on the next change); everything is always visible in the app |
| Script Properties | 500 KB in total | Keys and settings use under 2 KB |
| Google Sheets | 10 million cells per spreadsheet | Many years of applications |
| Google Drive | 15 GB shared with Gmail | Photos are compressed to 300 KB or less; a retention job removes old files |
| Request size | Apps Script accepts about 50 MB, the API allows 4 MB | Enough for a 2 MB PDF in base64. Each document is uploaded in its own request |
| Upload speed | Encrypting a 2 MB PDF takes a few seconds in Apps Script | Photos (300 KB) are quick; the app shows "Uploading document 1 of 2" |
