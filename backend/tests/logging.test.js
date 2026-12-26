const { test, describe, beforeEach, after } = require('node:test')
const assert = require('node:assert')
const { EventEmitter } = require('node:events')
const db = require('../db/db')
const { resetDb } = require('./helper')
const logger = require('../utils/logger')
const crashHandlers = require('../utils/crashHandlers')

beforeEach(resetDb)

after(() => db.destroy())

// Lines the logger writes, parsed.
const capture = () => {
  const lines = []
  const log = logger.create({ write: (text) => lines.push(JSON.parse(text)) })
  return { log, lines }
}

describe('log lines', () => {
  test('carry the service and version, and keep fields as fields', () => {
    const { log, lines } = capture()
    log.info({ job: 'billing', done: { locked: 2 } }, 'job finished')
    assert.strictEqual(lines[0].msg, 'job finished')
    assert.strictEqual(lines[0].service, 'myworkschedule')
    assert.ok(lines[0].version)
    assert.strictEqual(lines[0].job, 'billing')
    assert.deepStrictEqual(lines[0].done, { locked: 2 })
  })

  test('an error is logged with its type, message and stack', () => {
    const { log, lines } = capture()
    log.error({ err: new TypeError('broken') }, 'job failed')
    assert.strictEqual(lines[0].err.type, 'TypeError')
    assert.strictEqual(lines[0].err.message, 'broken')
    assert.match(lines[0].err.stack, /logging\.test\.js/)
  })

  test('the logger methods pass fields and message on to pino', (t) => {
    for (const level of ['info', 'warn', 'error', 'fatal']) {
      const call = t.mock.method(logger.base, level, () => {})
      logger[level]({ id: 1 }, 'text')
      assert.deepStrictEqual(call.mock.calls[0].arguments, [{ id: 1 }, 'text'])
    }
  })
})

describe('redaction', () => {
  test('credentials are hidden at the top level and when nested', () => {
    const { log, lines } = capture()
    log.info({
      password: 'p1',
      token: 't1',
      user: { password: 'p2', token: 't2' },
      body: { data: { password: 'p3' } },
      req: { headers: { cookie: 'session=abc', authorization: 'Bearer xyz' } },
      secret: 's1',
      headers: { cookie: 'session=def', authorization: 'Bearer uvw' }
    }, 'x')

    const text = JSON.stringify(lines[0])
    for (const value of ['p1', 'p2', 'p3', 't1', 't2', 's1', 'session=abc', 'session=def', 'Bearer xyz', 'Bearer uvw']) {
      assert.ok(!text.includes(value), `${value} was logged`)
    }
    assert.strictEqual(lines[0].user.password, '[Redacted]')
  })

  test('other fields are left alone', () => {
    const { log, lines } = capture()
    log.info({ user: { name: 'Anna' }, tokens: 3 }, 'x')
    assert.strictEqual(lines[0].user.name, 'Anna')
    assert.strictEqual(lines[0].tokens, 3)
  })
})

describe('crash handlers', () => {
  const install = (t) => {
    const proc = new EventEmitter()
    const exits = []
    const fatal = t.mock.method(logger.base, 'fatal', () => {})
    crashHandlers.install(proc, (code) => exits.push(code))
    return { proc, exits, fatal }
  }
  const settle = () => new Promise((resolve) => setImmediate(resolve))

  test('an uncaught exception is logged as fatal, noted for the admin, and ends the process', async (t) => {
    const { proc, exits, fatal } = install(t)
    proc.emit('uncaughtException', new Error('boom'))
    while (!exits.length) await settle()

    assert.deepStrictEqual(exits, [1])
    assert.strictEqual(fatal.mock.calls[0].arguments[0].kind, 'uncaughtException')
    assert.strictEqual(fatal.mock.calls[0].arguments[0].err.message, 'boom')
    const [event] = await db('audit_log').where({ action: 'error.unhandled' })
    assert.strictEqual(event.details.kind, 'uncaughtException')
    assert.strictEqual(event.details.message, 'boom')
  })

  test('an unhandled rejection with a non-error reason is handled too', async (t) => {
    const { proc, exits, fatal } = install(t)
    proc.emit('unhandledRejection', 'just text')
    while (!exits.length) await settle()

    assert.strictEqual(fatal.mock.calls[0].arguments[0].kind, 'unhandledRejection')
    assert.strictEqual(fatal.mock.calls[0].arguments[0].err.message, 'just text')
  })

  test('a second crash while exiting is ignored', async (t) => {
    const { proc, exits } = install(t)
    proc.emit('uncaughtException', new Error('one'))
    proc.emit('unhandledRejection', new Error('two'))
    while (!exits.length) await settle()
    await settle()

    assert.deepStrictEqual(exits, [1])
    assert.strictEqual((await db('audit_log').where({ action: 'error.unhandled' })).length, 1)
  })

  test('the process still exits when the database is down', async (t) => {
    const { proc, exits } = install(t)
    t.mock.method(require('../utils/events'), 'record', () => new Promise(() => {}))
    t.mock.timers.enable({ apis: ['setTimeout'] })
    proc.emit('uncaughtException', new Error('boom'))
    await settle()
    t.mock.timers.tick(2000)
    while (!exits.length) await settle()
    assert.deepStrictEqual(exits, [1])
  })
})

describe('request lines', () => {
  const express = require('express')
  const supertest = require('supertest')
  const middleware = require('../utils/middleware')

  // A tiny app with the request logger, whose lines are captured.
  const appWith = (slowMs, handler) => {
    const { log, lines } = capture()
    const app = express()
    app.use(middleware.createRequestLogger(slowMs, log))
    app.get('/', (request, response, next) => {
      request.user = { id: 7, barId: 3 }
      handler(request, response, next)
    })
    return { app, lines }
  }

  test('a request line has the user and the bar of the user', async () => {
    const { app, lines } = appWith(1000, (request, response) => response.json({}))
    await supertest(app).get('/?token=abc').expect(200)
    assert.strictEqual(lines[0].userId, 7)
    assert.strictEqual(lines[0].barId, 3)
    assert.strictEqual(lines[0].level, 30)
    assert.strictEqual(lines[0].req.path, '/')
  })

  test('a slow successful request is a warning, a fast one is not', async () => {
    const slow = appWith(20, (request, response) => setTimeout(() => response.json({}), 60))
    await supertest(slow.app).get('/').expect(200)
    assert.strictEqual(slow.lines[0].level, 40)

    const fast = appWith(10000, (request, response) => response.json({}))
    await supertest(fast.app).get('/').expect(200)
    assert.strictEqual(fast.lines[0].level, 30)
  })

  test('a server error stays an error even when slow', async () => {
    const { app, lines } = appWith(0, (request, response) => response.status(500).json({}))
    await supertest(app).get('/').expect(500)
    assert.strictEqual(lines[0].level, 50)
  })

  test('the unexpected-error line carries the request id', async (t) => {
    const { log, lines } = capture()
    const app = express()
    app.use(middleware.createRequestLogger(1000, log))
    app.get('/', () => { throw new Error('boom') })
    app.use(middleware.errorHandler)

    const response = await supertest(app).get('/').expect(500)
    const line = lines.find((entry) => entry.msg === 'unhandled error')
    assert.strictEqual(line.req.id, response.headers['x-request-id'])
    assert.strictEqual(line.err.message, 'boom')
  })
})

describe('event cap', () => {
  const events = require('../utils/events')

  test('hitting the cap and the end of the minute are logged with the dropped count', async (t) => {
    events.resetThrottle()
    const warn = t.mock.method(logger.base, 'warn', () => {})
    t.mock.timers.enable({ apis: ['Date'] })

    for (let i = 0; i < events.MAX_PER_MINUTE + 5; i++) await events.record('auth.login_failed')
    assert.strictEqual(warn.mock.calls.length, 1)
    assert.strictEqual(warn.mock.calls[0].arguments[0].action, 'auth.login_failed')
    assert.strictEqual((await db('audit_log').where({ action: 'auth.login_failed' })).length, events.MAX_PER_MINUTE)

    t.mock.timers.tick(61 * 1000)
    await events.record('auth.login_failed')
    assert.strictEqual(warn.mock.calls.length, 2)
    assert.strictEqual(warn.mock.calls[1].arguments[0].dropped, 5)
    events.resetThrottle()
  })

  test('staying under the cap logs nothing', async (t) => {
    events.resetThrottle()
    const warn = t.mock.method(logger.base, 'warn', () => {})
    for (let i = 0; i < 3; i++) await events.record('email.failed')
    assert.strictEqual(warn.mock.calls.length, 0)
  })
})
