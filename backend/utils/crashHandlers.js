// A crash outside a request (a stray promise, a callback of a timer) would
// otherwise leave only Node's plain-text stack trace. Log it as JSON, tell the
// admin if the database still answers, then exit: the process is in an unknown
// state, and Docker or the host restarts it.
const logger = require('./logger')
const events = require('./events')

const EVENT_WAIT_MS = 2000

const install = (proc = process, exit = (code) => process.exit(code)) => {
  let crashing = false

  const crash = (kind) => async (reason) => {
    if (crashing) return
    crashing = true
    const err = reason instanceof Error ? reason : new Error(String(reason))
    logger.fatal({ err, kind }, 'process crashed')
    // Don't wait for a broken database for long.
    await Promise.race([
      events.record('error.unhandled', { details: { kind, message: String(err.message).slice(0, 300) } }),
      new Promise((resolve) => setTimeout(resolve, EVENT_WAIT_MS).unref())
    ])
    exit(1)
  }

  proc.on('uncaughtException', crash('uncaughtException'))
  proc.on('unhandledRejection', crash('unhandledRejection'))
}

module.exports = { install }
