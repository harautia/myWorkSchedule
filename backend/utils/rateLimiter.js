const rateLimit = require('express-rate-limit')
const events = require('./events')
const { challengePayload } = require('./session')

// Answers like the default handler, and notes the event for the admin.
const limited = (name) => async (request, response, next, options) => {
  await events.record('auth.rate_limited', { details: { limiter: name, ip: request.ip } })
  response.status(options.statusCode).send(options.message)
}

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  // Mistyped attempts shouldn't lock out a user who then logs in correctly.
  skipSuccessfulRequests: true,
  handler: limited('login'),
  message: { error: 'too many login attempts, please try again later' }
})

// Failed logins per account, from any address: the IP limit above doesn't stop
// a botnet or rotating proxies guessing one account's password. Counts only
// failures, so a user who logs in correctly isn't affected; the key is the
// account named in the request, so it can't be reset by logging in elsewhere.
const loginAccountLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  keyGenerator: (request) => {
    const login = request.body?.login ?? request.body?.username
    return typeof login === 'string' && login.trim() ? `account:${login.trim().toLowerCase()}` : `ip:${request.ip}`
  },
  validate: { keyGeneratorIpFallback: false },
  handler: limited('loginAccount'),
  message: { error: 'too many login attempts, please try again later' }
})

// All login attempts from one address, successful or not. The failure limit
// above forgives successes, so without this someone with their own account
// could log in between guesses at other accounts and never be stopped.
const loginAttemptLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === 'test',
  handler: limited('loginAttempts'),
  message: { error: 'too many login attempts, please try again later' }
})

// Wrong two-factor codes: a six-digit code is easy to brute-force, so only a
// few tries per account in 15 minutes, from any address.
const twoFactorLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  keyGenerator: (request) => {
    const userId = request.user?.id ?? challengePayload(request)?.userId
    return userId ? `user:${userId}` : `ip:${request.ip}`
  },
  validate: { keyGeneratorIpFallback: false },
  handler: limited('twoFactor'),
  message: { error: 'too many wrong codes, please try again later' }
})

// Confirming a change to one's own account with the password: a stolen session
// mustn't be able to guess it. Counts only wrong passwords (403).
const accountPasswordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  requestWasSuccessful: (request, response) => response.statusCode !== 403,
  keyGenerator: (request) => `user:${request.user.id}`,
  handler: limited('accountPassword'),
  message: { error: 'too many wrong passwords, please try again later' }
})

// Password reset requests and invitation links: each request may send an email
// or try a token, so allow only a few per address.
const accountLinkLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  // Tests call these endpoints many times in a row.
  skip: () => process.env.NODE_ENV === 'test',
  handler: limited('accountLink'),
  message: { error: 'too many requests, please try again later' }
})

// Sign-up creates a bar and sends an email, so allow only a few per address an hour.
const signupLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === 'test',
  handler: limited('signup'),
  message: { error: 'too many sign-ups from this address, please try again later' }
})

// Invitations send email to addresses a manager types in, so a stolen manager
// account mustn't be able to send many (spec SEC-02).
const inviteLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 50,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === 'test',
  handler: limited('invite'),
  message: { error: 'too many invitations at once, please try again later' }
})

module.exports = { loginLimiter, loginAccountLimiter, loginAttemptLimiter, twoFactorLimiter, accountPasswordLimiter, accountLinkLimiter, signupLimiter, inviteLimiter }
