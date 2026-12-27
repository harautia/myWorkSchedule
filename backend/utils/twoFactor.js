// Checking the second step of a login: a code from the authenticator app, or
// one of the recovery codes.
const Users = require('../models/users')
const config = require('./config')
const { ADMIN } = require('./groups')
const totp = require('./totp')

// True when `code` is right for the user. A code from the app works once (the
// step is remembered); a recovery code works once and is then used up.
const verifySecondFactor = async (userId, code) => {
  if (typeof code !== 'string') return false
  const state = await Users.twoFactorOf(userId)
  if (!state?.totp_enabled_at) return false

  if (totp.looksLikeRecoveryCode(code)) {
    return Users.useRecoveryCode(userId, totp.hashRecoveryCode(code))
  }
  const secret = totp.decryptSecret(state.totp_secret)
  const step = secret && totp.matchingStep(secret, code)
  return step !== null && step !== undefined && Users.useTwoFactorStep(userId, step)
}

// What the app needs to know about the user's two-factor state.
const withTwoFactorFlags = (user) => ({
  ...user,
  twoFactorRequired: config.REQUIRE_ADMIN_2FA && user.groups.includes(ADMIN)
})

module.exports = { verifySecondFactor, withTwoFactorFlags }
