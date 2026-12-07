/**
 * Minimal SMTP adapter for RCOMSDEP email notifications.
 * Disabled unless CONFIG.mail.enabled === true. Plain SMTP (no STARTTLS/auth)
 * is used by this dev adapter; production deployments should use a mail service
 * or a transport that supports TLS/auth.
 */
import net from 'node:net'
import { CONFIG } from './config.mjs'
import { query } from './db.mjs'

export async function sendMail(userId, type, title, body) {
  if (!CONFIG.mail.enabled) return false
  const [rows] = await query('SELECT email, first_name, last_name FROM users WHERE id = ?', [userId])
  const row = rows && rows[0]
  const recipient = row?.email
  if (!recipient) return false
  const subject = `[RCOMSDEP] ${title}`
  const text = `Hello,\n\n${body || ''}\n\nView this in the RCOMSDEP platform: ${APP_BASE()}\n\n`
  const message = [
    `From: RCOMSDEP <rcomsdep@rcs.example>`,
    `To: ${recipient}`,
    `Subject: ${subject}`,
    `Date: ${new Date().toUTCString()}`,
    'Content-Type: text/plain; charset=UTF-8',
    '',
    text,
  ].join('\r\n')
  await smtpSend({ to: recipient, message })
  return true
}

function APP_BASE() {
  return `${process.env.APP_BASE_URL || `http://127.0.0.1:${CONFIG.app.port}`}/workspace`
}

function smtpSend({ to, message }) {
  const { host, port } = CONFIG.mail.smtp
  if (!host) return false
  return new Promise((resolve, reject) => {
    const sock = net.connect(Number(port), host)
    let buf = ''
    const resolvers = []
    sock.on('error', (err) => {
      resolvers.splice(0).forEach((r) => r(err))
      reject(err)
    })
    sock.on('connect', () => sock.write('HELO rcomsdep\r\n'))
    sock.on('data', (d) => {
      buf += d.toString('utf8')
      let idx
      while ((idx = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, idx)
        buf = buf.slice(idx + 1)
        const r = resolvers.shift()
        if (r) r(line)
      }
    })
    const wait = () => new Promise((r) => resolvers.push(r))
    const send = (line) => sock.write(line + '\r\n')
    async function run() {
      await wait()
      send('MAIL FROM:<rcomsdep@rcs.example>')
      await wait()
      send(`RCPT TO:<${to}>`)
      await wait()
      send('DATA')
      await wait()
      sock.write(message + '\r\n.\r\n')
      await wait()
      send('QUIT')
      await new Promise((r) => sock.end(r))
      resolve(true)
    }
    sock.on('connect', () => {
      run().catch(reject)
    })
    setTimeout(() => {
      sock.destroy()
      reject(new Error('SMTP timeout'))
    }, 8000).unref?.()
  })
}
