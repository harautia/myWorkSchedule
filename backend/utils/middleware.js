const { randomUUID } = require('node:crypto')
const jwt = require('jsonwebtoken')
const pinoHttp = require('pino-http')
const logger = require('./logger')
const events = require('./events')
const config = require('./config')
const billing = require('./billing')
const Bars = require('../models/bars')
const Organizations = require('../models/organizations')
const Users = require('../models/users')
const { ADMIN, MANAGER } = require('./groups')
const { supportedBarId } = require('./support')

const { SESSION_COOKIE } = require('./session')

// Verifies the session cookie and loads the user (with groups) into
// request.user. Loading from the database on every request means group
// changes take effect immediately, not only after the next login.
//
// A platform admin who hasn't set up two-factor login yet is refused
// everywhere except the routes that use requireSessionOnly (the setup itself
// and /api/me), so the setup is the only thing a stolen password would reach.
const authenticate = ({ allowWithoutTwoFactor }) => async (request, response, next) => {
  const token = request.cookies?.[SESSION_COOKIE]
  if (!token) return response.status(401).json({ error: 'not authenticated' })

  let payload
  try {
    payload = jwt.verify(token, config.SESSION_SECRET, { algorithms: ['HS256'] })
  } catch {
    return response.status(401).json({ error: 'not authenticated' })
  }

  const sessionUser = await Users.getSessionUser(payload.userId)
  // A token issued before the last password change is no longer valid.
  if (!sessionUser || payload.sessionVersion !== sessionUser.sessionVersion) {
    return response.status(401).json({ error: 'not authenticated' })
  }

  const { sessionVersion, lastSeenAt, ...user } = sessionUser
  user.twoFactorRequired = config.REQUIRE_ADMIN_2FA && user.groups.includes(ADMIN)
  if (user.twoFactorRequired && !user.twoFactorEnabled && !allowWithoutTwoFactor) {
    return response.status(403).json({ error: 'two-factor login must be set up first', twoFactorSetupRequired: true })
  }
  request.user = await withSupport(request, user)
  if (!request.user.supportMode) {
    Users.markSeen(user.id, lastSeenAt).catch((error) => logger.forRequest(request).error({ err: error, userId: user.id }, 'updating last_seen_at failed'))
  }
  next()
}

const requireAuth = authenticate({ allowWithoutTwoFactor: false })
const requireSessionOnly = authenticate({ allowWithoutTwoFactor: true })

// An admin in support mode sees the supported bar as a manager would, and
// can't change anything there (readOnlyInSupport).
const withSupport = async (request, user) => {
  if (!user.groups.includes(ADMIN)) return user
  const barId = supportedBarId(request, user.id)
  const bar = barId && await Bars.getById(barId)
  if (!bar) return user
  const organization = await Organizations.getByBarId(bar.id)
  return {
    ...user,
    groups: [ADMIN, MANAGER],
    role: null,
    barId: bar.id,
    barName: bar.name,
    organizationId: organization.id,
    employeeId: null,
    subscriptionStatus: organization.subscriptionStatus,
    supportMode: true
  }
}

const readOnlyInSupport = (request, response, next) => {
  if (request.user.supportMode && request.method !== 'GET') {
    return response.status(403).json({ error: 'support mode is read-only' })
  }
  next()
}

// The bar's subscription decides what it may do on the hosted service (spec
// BILL-06): read-only bars may only read, and locked or unfinished ones only
// load their settings (the app then shows the billing page). Runs after
// resolveBar. 402 tells the app the subscription is the reason.
const requireSubscription = async (request, response, next) => {
  if (!billing.isHosted()) return next()
  const organization = await Organizations.getByBarId(request.barId)
  const access = billing.accessFor(organization?.subscriptionStatus)
  const status = organization?.subscriptionStatus ?? null
  if (access === 'read_only' && request.method !== 'GET') {
    return response.status(402).json({ error: 'this bar is read-only because its subscription has ended', subscriptionStatus: status })
  }
  // A locked bar still loads its settings, and its owner can export the data.
  const allowed = request.method === 'GET' && request.baseUrl === '/api/bar' && ['/', '/export'].includes(request.path)
  if (access === 'billing_only' && !allowed) {
    return response.status(402).json({ error: 'this bar has no active subscription', subscriptionStatus: status })
  }
  next()
}

// Allows the request if the user is in at least one of the given groups.
const requireGroup = (...groups) => (request, response, next) => {
  if (!groups.some((group) => request.user.groups.includes(group))) {
    return response.status(403).json({ error: 'forbidden' })
  }
  next()
}

// Express leaves request.body undefined when a request has no JSON body. An
// empty object lets the routes answer 400 for missing fields as usual.
const defaultBody = (request, response, next) => {
  request.body ??= {}
  next()
}

// One JSON line per request when it finishes: method, path, status, duration,
// request id, the user and the user's bar. Never the query string (it can hold
// tokens), the body or the cookies. The id is also sent as X-Request-Id, so a
// user's "something went wrong" can be found in the log. A successful request
// slower than SLOW_REQUEST_MS is logged as a warning.
const SLOW_REQUEST_MS = 1000

const createRequestLogger = (slowMs = SLOW_REQUEST_MS, log = logger.base) => pinoHttp({
  logger: log,
  genReqId: (request, response) => {
    request.startedAt = Date.now()
    const id = randomUUID()
    response.setHeader('X-Request-Id', id)
    return id
  },
  autoLogging: { ignore: (request) => request.url === '/api/health' },
  customLogLevel: (request, response, error) => {
    if (error || response.statusCode >= 500) return 'error'
    if (response.statusCode >= 400) return 'warn'
    if (Date.now() - request.startedAt > slowMs) return 'warn'
    return 'info'
  },
  customProps: (request) => ({ userId: request.user?.id ?? null, barId: request.user?.barId ?? null }),
  serializers: {
    req: (request) => ({ id: request.id, method: request.method, path: request.url.split('?')[0] }),
    res: (response) => ({ status: response.statusCode })
  }
})

const requestLogger = createRequestLogger()

const unknownEndpoint = (request, response) => {
  response.status(404).send({ error: 'unknown endpoint' })
}

// Answers every error as JSON. Errors that Express or its body parser raise
// about the request itself carry a 4xx status; anything else is a bug or an
// outage, so its details go to the log only.
const errorHandler = async (error, request, response, next) => {
  if (response.headersSent) return next(error)

  if (error.type === 'entity.parse.failed') {
    return response.status(400).json({ error: 'the request body is not valid JSON' })
  }
  if (error.type === 'entity.too.large') {
    return response.status(413).json({ error: 'the request body is too large' })
  }
  if (error.status >= 400 && error.status < 500) {
    return response.status(error.status).json({ error: 'invalid request' })
  }

  logger.forRequest(request).error({ err: error }, 'unhandled error')
  await events.record('error.unhandled', {
    actorUserId: request.user?.id ?? null,
    details: { requestId: request.id, method: request.method, path: request.path, message: String(error.message).slice(0, 300) }
  })
  response.status(500).json({ error: 'something went wrong, please try again later' })
}

module.exports = {
  SESSION_COOKIE,
  requireAuth,
  requireSessionOnly,
  requireGroup,
  readOnlyInSupport,
  requireSubscription,
  defaultBody,
  requestLogger,
  createRequestLogger,
  SLOW_REQUEST_MS,
  unknownEndpoint,
  errorHandler
}
