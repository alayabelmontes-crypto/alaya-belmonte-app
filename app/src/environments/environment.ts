/**
 * Production configuration.
 *
 * Both values below are PUBLIC by design (they are visible to anyone who opens
 * the app in a browser). They are not secrets. Never put a secret in this file.
 *
 * - googleClientId: OAuth 2.0 Web client ID from Google Cloud Console
 *   (society account). Looks like 1234567890-abc.apps.googleusercontent.com
 * - apiUrl: the Apps Script web app "/exec" URL from `clasp deploy`.
 */
export const environment = {
  production: true,
  appName: 'Alaya Belmonte',
  googleClientId: '490397400149-p0u61utvnnv8opcn0b96pq77tr4oe033.apps.googleusercontent.com',
  apiUrl: 'https://script.google.com/macros/s/AKfycbyd37YdsPHtbgEHUF7MyE6pyJoO2PPMgHqc4OVaqylQCCwagVXJs7DhW7R4LBPQ-LSsaQ/exec',
  /** Shows the layout preview role picker on the login page. Never true in production. */
  devPreview: false,
};
