// Events the platform admin should see in the app (spec ADM-02, SEC-06): failed
// logins, rate limiting, errors, failed jobs, email and Stripe failures. They
// go to the audit log next to the support and billing actions, and the low-value
// ones are deleted after RETENTION_DAYS. Recording never throws: a broken
// database must not turn a failed login into a second failure.
const AuditLog = require('../models/auditLog')
const logger = require('./logger')

const RETENTION_DAYS = 90

// Deleted by the retention job. The other audit actions (support, billing,
// erasure, exports) are kept.
const EVENT_ACTIONS = [
  'auth.login_failed',
  'auth.rate_limited',
  'auth.2fa_failed',
  'error.unhandled',
  'job.failed',
  'email.failed',
  'stripe.webhook_failed'
]

// At most this many events of one kind a minute: a flood (e.g. a script
// guessing logins from many addresses) mustn't fill the table. The log
// on stdout still has everything.
const MAX_PER_MINUTE = 60
const windows = new Map()

// A flood is told in the log: once when the cap is hit, and with the total
// when the minute ends.
const allowed = (action, now = Date.now()) => {
  const window = windows.get(action)
  if (!window || now - window.start >= 60 * 1000) {
    const dropped = window ? window.count - MAX_PER_MINUTE : 0
    if (dropped > 0) logger.warn({ action, dropped }, 'events were dropped by the per-minute cap')
    windows.set(action, { start: now, count: 1 })
    return true
  }
  window.count += 1
  if (window.count === MAX_PER_MINUTE + 1) {
    logger.warn({ action, limit: MAX_PER_MINUTE }, 'event cap reached, dropping events for up to a minute')
  }
  return window.count <= MAX_PER_MINUTE
}

const record = async (action, { details = {}, actorUserId = null, organizationId = null, barId = null } = {}) => {
  if (!allowed(action)) return
  try {
    await AuditLog.add({ action, actorUserId, organizationId, barId, details })
  } catch (error) {
    logger.error({ err: error, action }, 'recording event failed')
  }
}

const purgeOld = async () => ({
  eventsDeleted: await AuditLog.purgeOlderThan(EVENT_ACTIONS, RETENTION_DAYS)
})

// Tests: forget the per-minute counts.
const resetThrottle = () => windows.clear()

module.exports = { EVENT_ACTIONS, RETENTION_DAYS, MAX_PER_MINUTE, record, purgeOld, resetThrottle }
