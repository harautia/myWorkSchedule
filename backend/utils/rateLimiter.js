const rateLimit = require('express-rate-limit')
const events = require('./events')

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

module.exports = { loginLimiter, accountLinkLimiter, signupLimiter, inviteLimiter }
