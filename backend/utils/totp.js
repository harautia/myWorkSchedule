// Time-based one-time passwords (RFC 6238) for two-factor login: 6 digits,
// 30 seconds, SHA-1, as every authenticator app expects. Written with node:crypto
// so the app needs no extra package.
const crypto = require('node:crypto')
const config = require('./config')

const STEP_SECONDS = 30
const DIGITS = 6
// A code is also accepted one step before or after the current one, for clocks
// that are a little off.
const WINDOW = 1
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

const base32Encode = (buffer) => {
  let bits = ''
  for (const byte of buffer) bits += byte.toString(2).padStart(8, '0')
  let out = ''
  for (let i = 0; i < bits.length; i += 5) out += ALPHABET[parseInt(bits.slice(i, i + 5).padEnd(5, '0'), 2)]
  return out
}

const base32Decode = (text) => {
  let bits = ''
  for (const char of text.replace(/=+$/, '')) bits += ALPHABET.indexOf(char).toString(2).padStart(5, '0')
  const bytes = []
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2))
  return Buffer.from(bytes)
}

// A new secret: 160 random bits as base32 (what authenticator apps take).
const generateSecret = () => base32Encode(crypto.randomBytes(20))

const stepAt = (time = Date.now()) => Math.floor(time / 1000 / STEP_SECONDS)

const codeFor = (secret, step) => {
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(step))
  const hmac = crypto.createHmac('sha1', base32Decode(secret)).update(counter).digest()
  const offset = hmac[hmac.length - 1] & 0x0f
  const value = hmac.readUInt32BE(offset) & 0x7fffffff
  return String(value % 10 ** DIGITS).padStart(DIGITS, '0')
}

// The step the code belongs to (within the window of `time`), or null.
const matchingStep = (secret, code, time = Date.now()) => {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code.trim())) return null
  const given = Buffer.from(code.trim())
  const now = stepAt(time)
  let found = null
  // Every step is compared, so the time taken doesn't reveal which one matched.
  for (let step = now - WINDOW; step <= now + WINDOW; step += 1) {
    if (crypto.timingSafeEqual(Buffer.from(codeFor(secret, step)), given)) found = step
  }
  return found
}

// The link an authenticator app opens (also what a QR code holds).
const otpauthUrl = (secret, account, issuer = 'myWorkSchedule') =>
  `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(account)}` +
  `?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=${DIGITS}&period=${STEP_SECONDS}`

// The secret is encrypted in the database with a key derived from SESSION_SECRET
// (AES-256-GCM), so a copy of the database alone can't generate codes.
// Changing SESSION_SECRET makes stored secrets unreadable: reset the account's
// two-factor login (npm run reset-2fa) and set it up again.
const key = () => Buffer.from(crypto.hkdfSync('sha256', config.SESSION_SECRET, '', 'myworkschedule-totp', 32))

const encryptSecret = (secret) => {
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv)
  const data = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()])
  return [iv, cipher.getAuthTag(), data].map((part) => part.toString('base64')).join('.')
}

// The secret, or null when it can't be read (wrong key, damaged).
const decryptSecret = (stored) => {
  try {
    const [iv, tag, data] = stored.split('.').map((part) => Buffer.from(part, 'base64'))
    const decipher = crypto.createDecipheriv('aes-256-gcm', key(), iv)
    decipher.setAuthTag(tag)
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8')
  } catch {
    return null
  }
}

// Recovery codes for when the phone is lost: shown once, stored as hashes,
// each works once. 10 random characters in two groups, e.g. 'k3j9x-q2m7p'.
const RECOVERY_COUNT = 8
const RECOVERY_CHARS = 'abcdefghjkmnpqrstuvwxyz23456789'
const newRecoveryCode = () => {
  const chars = Array.from(crypto.randomBytes(10), (byte) => RECOVERY_CHARS[byte % RECOVERY_CHARS.length])
  return `${chars.slice(0, 5).join('')}-${chars.slice(5).join('')}`
}
const generateRecoveryCodes = () => Array.from({ length: RECOVERY_COUNT }, newRecoveryCode)
const normaliseRecoveryCode = (code) => String(code).trim().toLowerCase().replace(/\s/g, '')
const hashRecoveryCode = (code) => crypto.createHash('sha256').update(normaliseRecoveryCode(code)).digest('hex')
const looksLikeRecoveryCode = (code) => /^[a-z0-9]{5}-[a-z0-9]{5}$/.test(normaliseRecoveryCode(code))

module.exports = {
  generateSecret,
  matchingStep,
  codeFor,
  stepAt,
  otpauthUrl,
  encryptSecret,
  decryptSecret,
  generateRecoveryCodes,
  hashRecoveryCode,
  looksLikeRecoveryCode
}
