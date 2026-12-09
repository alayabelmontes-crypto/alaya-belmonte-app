/**
 * Development configuration (used by `ng serve`). See environment.ts for the
 * meaning of each value. These values are public, not secrets.
 */
export const environment = {
  production: false,
  appName: 'Alaya Belmonte (dev)',
  googleClientId: '490397400149-p0u61utvnnv8opcn0b96pq77tr4oe033.apps.googleusercontent.com',
  apiUrl: 'https://script.google.com/macros/s/AKfycbyd37YdsPHtbgEHUF7MyE6pyJoO2PPMgHqc4OVaqylQCCwagVXJs7DhW7R4LBPQ-LSsaQ/exec',
  /**
   * Lets a developer preview the shell as any role without a backend.
   * Only affects what the browser shows; the API enforces every permission.
   */
  devPreview: true,
};
