// Setting up and turning off two-factor login for the logged-in user (spec
// AUTH-05). Open to every account; required for platform admins, who can't
// turn it off. These routes also work for an admin who hasn't set it up yet
// (requireSessionOnly), because that is how they get past the requirement.
const twoFactorRouter = require('express').Router()
const Users = require('../models/users')
const AuditLog = require('../models/auditLog')
const config = require('../utils/config')
const totp = require('../utils/totp')
const { verifyPassword } = require('../utils/passwords')
const { verifySecondFactor } = require('../utils/twoFactor')
const { twoFactorLimiter } = require('../utils/rateLimiter')
const { requireSessionOnly } = require('../utils/middleware')
const { startSession } = require('../utils/session')
const events = require('../utils/events')
const { ADMIN } = require('../utils/groups')

twoFactorRouter.use(requireSessionOnly)

const isRequired = (user) => config.REQUIRE_ADMIN_2FA && user.groups.includes(ADMIN)

// { enabled, required, recoveryCodesLeft }
twoFactorRouter.get('/', async (request, response) => {
  const state = await Users.twoFactorOf(request.user.id)
  response.json({
    enabled: Boolean(state.totp_enabled_at),
    required: isRequired(request.user),
    recoveryCodesLeft: state.totp_enabled_at ? state.totp_recovery_hashes.length : 0
  })
})

// Starts the setup: a new secret to type into the authenticator app. It isn't
// active until /enable has confirmed it with a code. Starting again replaces
// an unfinished secret.
twoFactorRouter.post('/setup', async (request, response) => {
  const secret = totp.generateSecret()
  const started = await Users.startTwoFactor(request.user.id, totp.encryptSecret(secret))
  if (!started) return response.status(409).json({ error: 'two-factor login is already on' })
  response.json({ secret, otpauthUrl: totp.otpauthUrl(secret, request.user.email || request.user.username) })
})

// Confirms the setup with a code from the app and turns it on. The recovery
// codes in the answer are shown once and can't be read again.
twoFactorRouter.post('/enable', twoFactorLimiter, async (request, response) => {
  const state = await Users.twoFactorOf(request.user.id)
  if (state.totp_enabled_at) return response.status(409).json({ error: 'two-factor login is already on' })
  const secret = state.totp_secret && totp.decryptSecret(state.totp_secret)
  if (!secret) return response.status(400).json({ error: 'start the setup first' })

  const step = totp.matchingStep(secret, request.body.code)
  if (step === null) {
    await events.record('auth.2fa_failed', { actorUserId: request.user.id, details: { ip: request.ip, during: 'setup' } })
    return response.status(400).json({ error: 'the code is wrong; check the time on your phone and try again' })
  }

  const recoveryCodes = totp.generateRecoveryCodes()
  const enabled = await Users.enableTwoFactor(request.user.id, step, recoveryCodes.map(totp.hashRecoveryCode))
  if (!enabled) return response.status(409).json({ error: 'two-factor login is already on' })
  await AuditLog.add({ action: 'auth.2fa_enabled', actorUserId: request.user.id })
  response.json({ recoveryCodes })
})

// Turns it off: needs the password and a current code (or a recovery code).
// Not for admins. Ends all sessions, then logs this one in again.
twoFactorRouter.post('/disable', twoFactorLimiter, async (request, response) => {
  if (isRequired(request.user)) {
    return response.status(403).json({ error: 'two-factor login is required for administrators' })
  }
  const { password, code } = request.body
  const row = await Users.findByLogin(request.user.username)
  const passwordOk = typeof password === 'string' && await verifyPassword(password, row.password_hash)
  if (!passwordOk || !(await verifySecondFactor(row.id, code))) {
    await events.record('auth.2fa_failed', { actorUserId: row.id, details: { ip: request.ip, during: 'disable' } })
    return response.status(401).json({ error: 'wrong password or code' })
  }

  await Users.clearTwoFactor(row.id)
  await AuditLog.add({ action: 'auth.2fa_disabled', actorUserId: row.id })
  startSession(response, { id: row.id, session_version: row.session_version + 1 })
  response.json({ ok: true })
})

module.exports = twoFactorRouter
