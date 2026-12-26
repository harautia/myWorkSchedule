// Structured JSON logs on stdout (read them with `docker compose logs`). The
// level comes from LOG_LEVEL; tests are silent. Call like pino:
//   logger.info('text')
//   logger.error({ err: error, job: 'billing' }, 'job failed')
// Put what you might filter on (job, ids, counts) in the fields, not in the text.
// An Error goes in `err`: it is logged with its type, message and stack.
const pino = require('pino')
const config = require('./config')

const options = {
  level: process.env.NODE_ENV === 'test' ? 'silent' : config.LOG_LEVEL,
  base: { service: 'myworkschedule', version: config.VERSION },
  timestamp: pino.stdTimeFunctions.isoTime,
  // Never write credentials, even if one is logged by mistake. A path with * matches
  // one level, so list the depths a field can plausibly sit at.
  redact: {
    paths: [
      'req.headers.cookie',
      'req.headers.authorization',
      ...['password', 'token', 'secret', 'cookie', 'authorization'].flatMap((name) => [name, `*.${name}`, `*.*.${name}`])
    ],
    censor: '[Redacted]'
  }
}

const base = pino(options)

// For tests: the same settings, writing to `destination` at the given level.
const create = (destination, level = 'info') => pino({ ...options, level }, destination)

const info = (...params) => base.info(...params)
const warn = (...params) => base.warn(...params)
const error = (...params) => base.error(...params)
const fatal = (...params) => base.fatal(...params)

// The logger of a request: its lines carry the request id. Code that can run without
// one (tests, a bare Express app) gets the plain logger.
const forRequest = (request) => request?.log ?? base

module.exports = { base, create, forRequest, info, warn, error, fatal }
