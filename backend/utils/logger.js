// Structured JSON logs on stdout (read them with `docker compose logs`). The
// level comes from LOG_LEVEL; tests are silent. Call sites keep using
// logger.info('text', value) like console.log; `base` is the pino instance for
// structured fields.
const util = require('node:util')
const pino = require('pino')
const config = require('./config')

const base = pino({
  level: process.env.NODE_ENV === 'test' ? 'silent' : config.LOG_LEVEL,
  base: { service: 'myworkschedule', version: config.VERSION },
  timestamp: pino.stdTimeFunctions.isoTime,
  // Never write credentials, even if one is logged by mistake.
  redact: ['req.headers.cookie', 'req.headers.authorization', 'password', 'token']
})

const line = (params) => util.format(...params)

const info = (...params) => base.info(line(params))
const warn = (...params) => base.warn(line(params))
const error = (...params) => base.error(line(params))

module.exports = { base, info, warn, error }
