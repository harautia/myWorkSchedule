const Users = require('../models/users')
const AuditLog = require('../models/auditLog')
const { verifyPassword } = require('../utils/passwords')
const { loginLimiter, loginAccountLimiter, loginAttemptLimiter, twoFactorLimiter, accountPasswordLimiter } = require('../utils/rateLimiter')
const { requireAuth, requireGroup, requireSessionOnly } = require('../utils/middleware')
const { ADMIN } = require('../utils/groups')
const { UNIQUE_VIOLATION } = require('../utils/accounts')
const { isEmail, EMAIL_ERROR } = require('../utils/validation')
const events = require('../utils/events')
const { verifySecondFactor, withTwoFactorFlags } = require('../utils/twoFactor')
const { startSession, endSession, sessionPayload, startChallenge, challengePayload, endChallenge } = require('../utils/session')

const authRouter = require('express').Router()

// Checked against when the account doesn't exist, so a login takes about the
// same time whether or not the email or username is valid.
const DUMMY_HASH = 'scrypt$00000000000000000000000000000000$' + '0'.repeat(128)

// { login, password }: login is an email address or a username. The older
// field name `username` still works.
authRouter.post('/login', loginAttemptLimiter, loginLimiter, loginAccountLimiter, async (request, response) => {
  const login = request.body.login ?? request.body.username
  const { password } = request.body
  if (typeof login !== 'string' || !login.trim() || typeof password !== 'string') {
    return response.status(400).json({ error: 'email (or username) and password are required' })
  }

  const row = await Users.findByLogin(login)
  const valid = await verifyPassword(password, row?.password_hash ?? DUMMY_HASH)
  if (!row || !valid) {
    // Only an existing account is named: what was typed for an unknown login
    // might be a password put in the wrong field.
    await events.record('auth.login_failed', {
      actorUserId: row?.id ?? null,
      details: { ip: request.ip, accountExists: Boolean(row) }
    })
    return response.status(401).json({ error: 'invalid email, username or password' })
  }

  // With two-factor login the password isn't enough: the code comes next.
  if (row.totp_enabled_at) {
    startChallenge(response, row)
    return response.json({ twoFactorRequired: true })
  }

  startSession(response, row)
  await Users.markSeen(row.id, row.last_seen_at)
  response.json(withTwoFactorFlags(await Users.getById(row.id)))
})

// { code }: the second step, after /login answered twoFactorRequired. The code
// is from the authenticator app, or a recovery code.
authRouter.post('/login/2fa', loginAttemptLimiter, twoFactorLimiter, async (request, response) => {
  const challenge = challengePayload(request)
  const row = challenge && await Users.findById(challenge.userId)
  if (!row || row.session_version !== challenge.sessionVersion) {
    endChallenge(response)
    return response.status(401).json({ error: 'the login has expired, please log in again' })
  }

  if (!(await verifySecondFactor(row.id, request.body.code))) {
    await events.record('auth.2fa_failed', { actorUserId: row.id, details: { ip: request.ip, during: 'login' } })
    return response.status(401).json({ error: 'the code is wrong' })
  }

  endChallenge(response)
  startSession(response, row)
  await Users.markSeen(row.id, row.last_seen_at)
  response.json(withTwoFactorFlags(await Users.getById(row.id)))
})

// Ends the session for good: a copy of the cookie stops working too, on every
// device, because the account's session_version is bumped. Needs no login, so a
// user whose cookie has expired can still clear it.
authRouter.post('/logout', async (request, response) => {
  const payload = sessionPayload(request)
  if (payload) await Users.revokeSessions(payload.userId, payload.sessionVersion)
  endSession(response)
  response.json({ ok: true })
})

// The logged-in user: { id, username, email, name, groups, barId, barName, employeeId }
authRouter.get('/me', requireSessionOnly, (request, response) => {
  response.json(request.user)
})

// { email, password }: a platform admin sets or changes their own email. Only
// for admins: everyone else's email is changed by their manager or an admin,
// but nobody is above the admin. The password is asked for because the email
// is used for logging in and for password resets. A wrong one answers 403, as
// a 401 would make the app think the session has ended.
authRouter.put('/me/email', requireAuth, requireGroup(ADMIN), accountPasswordLimiter, async (request, response) => {
  const { email, password } = request.body
  if (!isEmail(email)) return response.status(400).json({ error: EMAIL_ERROR })
  if (typeof password !== 'string') return response.status(400).json({ error: 'password is required' })

  const row = await Users.findById(request.user.id)
  if (!(await verifyPassword(password, row.password_hash))) {
    return response.status(403).json({ error: 'wrong password' })
  }

  const address = email.trim().toLowerCase()
  if (address !== row.email) {
    try {
      await Users.update(row.id, { email: address })
    } catch (error) {
      if (error.code !== UNIQUE_VIOLATION) throw error
      return response.status(409).json({ error: `email ${address} is already in use` })
    }
    await AuditLog.add({ action: 'auth.email_changed', actorUserId: row.id })
  }
  response.json({ email: address })
})

module.exports = authRouter
