const Users = require('../models/users')
const { verifyPassword } = require('../utils/passwords')
const { loginLimiter, loginAccountLimiter, loginAttemptLimiter } = require('../utils/rateLimiter')
const { requireAuth } = require('../utils/middleware')
const events = require('../utils/events')
const { startSession, endSession, sessionPayload } = require('../utils/session')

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

  startSession(response, row)
  await Users.markSeen(row.id, row.last_seen_at)
  response.json(await Users.getById(row.id))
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
authRouter.get('/me', requireAuth, (request, response) => {
  response.json(request.user)
})

module.exports = authRouter
