// Login sessions: a signed token in an httpOnly cookie.
const jwt = require('jsonwebtoken')
const config = require('./config')

const SESSION_COOKIE = 'session'
const SESSION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000 // 7 days

const cookieOptions = {
  httpOnly: true,
  secure: config.COOKIE_SECURE,
  sameSite: 'lax'
}

// Logs the user in: `user` is a users row (id and session_version).
const startSession = (response, user) => {
  const token = jwt.sign(
    { userId: user.id, sessionVersion: user.session_version },
    config.SESSION_SECRET,
    { expiresIn: '7d' }
  )
  response.cookie(SESSION_COOKIE, token, { ...cookieOptions, maxAge: SESSION_MAX_AGE_MS })
}

// The verified contents of the request's session cookie, or null.
const sessionPayload = (request) => {
  const token = request.cookies?.[SESSION_COOKIE]
  if (!token) return null
  try {
    return jwt.verify(token, config.SESSION_SECRET, { algorithms: ['HS256'] })
  } catch {
    return null
  }
}

const endSession = (response) => response.clearCookie(SESSION_COOKIE, cookieOptions)

// Between the password and the two-factor code: a short-lived cookie that only
// says "this password was right". It isn't a session and opens nothing.
const CHALLENGE_COOKIE = 'login_challenge'
const CHALLENGE_MAX_AGE_MS = 5 * 60 * 1000

const startChallenge = (response, user) => {
  const token = jwt.sign(
    { kind: 'two-factor', userId: user.id, sessionVersion: user.session_version },
    config.SESSION_SECRET,
    { expiresIn: '5m' }
  )
  response.cookie(CHALLENGE_COOKIE, token, { ...cookieOptions, maxAge: CHALLENGE_MAX_AGE_MS })
}

const challengePayload = (request) => {
  const token = request.cookies?.[CHALLENGE_COOKIE]
  if (!token) return null
  try {
    const payload = jwt.verify(token, config.SESSION_SECRET, { algorithms: ['HS256'] })
    return payload.kind === 'two-factor' ? payload : null
  } catch {
    return null
  }
}

const endChallenge = (response) => response.clearCookie(CHALLENGE_COOKIE, cookieOptions)

module.exports = { SESSION_COOKIE, startSession, endSession, sessionPayload, startChallenge, challengePayload, endChallenge }
