export function env(name, fallback) {
  const value = process.env[name]
  return value === undefined || value === '' ? fallback : value
}

export const CONFIG = {
  app: {
    name: 'RCOMSDEP',
    port: Number(env('PORT', 3001)),
    host: env('HOST', '127.0.0.1'),
    environment: env('NODE_ENV', 'development'),
  },
  db: {
    host: env('DB_HOST', '127.0.0.1'),
    port: Number(env('DB_PORT', 3306)),
    user: env('DB_USER', 'root'),
    password: env('DB_PASS', ''),
    database: env('DB_NAME', 'rcomsdep'),
  },
  session: {
    secret: env('SESSION_SECRET', 'rcomsdep-dev-session-secret'),
    cookieName: 'rcomsdep_session',
    days: Number(env('SESSION_DAYS', 7)),
    failedLoginLockoutAfter: Number(env('LOCKOUT_AFTER_FAILURES', 5)),
    lockoutMinutes: Number(env('LOCKOUT_MINUTES', 15)),
  },
  mail: {
    enabled: env('MAIL_ENABLED', 'false') === 'true',
    smtp: {
      host: env('MAIL_HOST', '127.0.0.1'),
      port: Number(env('MAIL_PORT', 25)),
      user: env('MAIL_USER', ''),
      password: env('MAIL_PASS', ''),
    },
  },
  features: {
    entraIdEnabled: env('ENTRA_ID_ENABLED', 'false') === 'true',
  },
  files: {
    // Private document object storage (outside htdocs).
    dir: env('DOC_STORAGE_DIR', 'C:\\xampp\\htdocs\\RCOMSDEP\\backend\\storage'),
  },
}

export const APP_BASE_URL = env('APP_BASE_URL', `http://127.0.0.1:${CONFIG.app.port}`)
