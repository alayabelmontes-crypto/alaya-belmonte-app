# Deploying and installing the app

Three parts are published separately:

| Part | Where | How it is updated |
|---|---|---|
| Server (API) | Google Apps Script | `clasp push` + `clasp redeploy` (see SETUP.md) |
| Web app | Cloudflare Workers (free) | **Automatically**, by GitHub after every change that passes the checks |
| Android app | APK file from GitHub | Built by GitHub when you ask for it (below) |

To check which web version someone is using, open **Account**: the last line shows
"App version" (the first 7 characters of the GitHub commit) and when it was built.

---

## 1. Automatic web deploys (one-time setup)

GitHub runs the tests on every change. When they pass, the workflow **Deploy web app**
builds the app and publishes it to Cloudflare. It needs two secrets, which only the
society account can see. Nobody else, including Claude, ever needs their values.

1. **Cloudflare API token.** Sign in to Cloudflare with the society account, then go to
   **My Profile → API Tokens → Create Token**. Choose the template **Edit Cloudflare Workers**.
   Under *Account Resources* choose the society account, then **Continue → Create Token**. Copy the token.
2. **Cloudflare account ID.** In the Cloudflare dashboard, open **Workers & Pages**. The
   *Account ID* is shown on the right. Copy it.
3. **Add both to GitHub.** In the GitHub repository go to **Settings → Secrets and variables →
   Actions → New repository secret**:
   - `CLOUDFLARE_API_TOKEN`: the token from step 1
   - `CLOUDFLARE_ACCOUNT_ID`: the ID from step 2
4. **Test it.** Go to **Actions → Deploy web app → Run workflow**. A green tick means it worked. The
   run summary shows the version it published.

If the Cloudflare project was earlier connected to GitHub inside Cloudflare (*Settings → Builds*),
disconnect it there, so the site is not built twice.

**Updates on phones.** The installed app checks for a new version when it opens, every 30 minutes
and whenever it comes back to the screen. It then shows *"A new version of the app is ready"* with a
**Reload** button.

## 2. Install the web app on a phone (recommended for everyone)

The web app works like a normal app: it gets an icon on the home screen, opens full screen and
still opens without internet. Loading and sending data need internet.

- **Android (Chrome):** open the app link and sign in. Then tap **⋮ → Install app** (or *Add to
  Home screen*).
- **iPhone (Safari):** open the app link, tap **Share → Add to Home Screen**.
- **Laptop (Chrome or Edge):** click the install icon at the right end of the address bar.

## 3. Android app (APK)

The APK is optional; the installed web app above does the same job. The APK is useful for people who
prefer a real app file.

### 3a. Signing key (one time, on the developer's computer)

Google sign-in inside the Android app only works for an APK signed with the society's own key, and
Android only installs updates signed with the same key. **Keep this key safe: if it is lost, a new app
has to be installed from scratch.**

1. Create the key (Java is needed; it comes with Android Studio):
   ```bash
   keytool -genkeypair -v -keystore alaya-release.jks -alias alaya -keyalg RSA -keysize 2048 -validity 10000
   ```
   Choose a strong password and write it down. Store `alaya-release.jks` and the password offline, with
   the other keys (never in the repository).
2. Print its SHA-1 fingerprint (needed in step 3c):
   ```bash
   keytool -list -v -keystore alaya-release.jks -alias alaya
   ```
3. Turn the key file into text for GitHub:
   ```bash
   base64 -w0 alaya-release.jks > alaya-release.b64
   ```
   On a Mac use `base64 -i alaya-release.jks -o alaya-release.b64`.

### 3b. GitHub secrets for signing

In **Settings → Secrets and variables → Actions**, add:

| Secret | Value |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | the whole content of `alaya-release.b64` |
| `ANDROID_KEYSTORE_PASSWORD` | the keystore password |
| `ANDROID_KEY_ALIAS` | `alaya` |
| `ANDROID_KEY_PASSWORD` | the key password (the same as the keystore password unless you chose another) |

Then delete `alaya-release.b64` from the computer.

### 3c. Allow Google sign-in in the Android app (one time)

1. Open https://console.cloud.google.com with the society account and pick the project that has
   the app's web sign-in client.
2. Go to **APIs & Services → Credentials → Create credentials → OAuth client ID**.
3. Choose application type **Android**:
   - Package name: `org.alayabelmonte.app`
   - SHA-1 certificate fingerprint: the SHA-1 from step 3a.2
4. Click **Create**. Nothing has to be copied back into the app: the app keeps using the existing web
   client ID, and Google accepts the sign-in because the package name and key match.

### 3d. Build and share the APK

- **Any time:** go to **Actions → Android APK → Run workflow**. When it finishes, open the run and
  download **alaya-belmonte-apk** under *Artifacts* (a zip with the APK inside).
- **For a release:** create a tag such as `v1.0.0` (GitHub: **Releases → Draft a new release → Choose
  a tag**). The APK is attached to the release, so residents can download it from its page.

Without the signing secrets the workflow builds a *debug* APK. It opens, but Google sign-in does not
work in it.

**Installing on a phone:** open the APK file on the phone and allow *Install unknown apps* for the
browser or file manager when asked.

## 4. Security headers

`app/public/_headers` is published with the site. It sets:

- **Content-Security-Policy:** only the app itself, the Apps Script API (`script.google.com`) and
  Google sign-in (`accounts.google.com`) may be used. Pages cannot be put inside other sites' frames.
- **Strict-Transport-Security:** HTTPS only.
- **X-Content-Type-Options, Referrer-Policy, Permissions-Policy:** the camera is allowed only for the
  app itself; microphone, location and payment are off.

If the API address ever moves to another host, add it to `connect-src` in that file.

## 5. Service worker and privacy

The service worker keeps only the app's own files (HTML, scripts, styles, icons) for offline use.
It never stores API answers, personal data, documents or receipts: the API uses POST requests,
which it does not cache.
