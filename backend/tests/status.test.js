const { test, describe, beforeEach, after } = require('node:test')
const assert = require('node:assert')
const express = require('express')
const supertest = require('supertest')
const app = require('../app')
const db = require('../db/db')
const AuditLog = require('../models/auditLog')
const events = require('../utils/events')
const middleware = require('../utils/middleware')
const { trackJob } = require('../utils/status')
const { resetDb, loginAs } = require('./helper')

const api = supertest(app)

let admin

beforeEach(async () => {
  await resetDb()
  events.resetThrottle()
  admin = await loginAs('admin')
})

after(() => db.destroy())

const recorded = (action) => db('audit_log').where({ action }).orderBy('id')

describe('only admins see the service page', () => {
  test('others get 401 or 403', async () => {
    for (const path of ['/api/admin/status', '/api/admin/events']) {
      await api.get(path).expect(401)
      for (const username of ['anna', 'mikko']) {
        const agent = await loginAs(username)
        await agent.get(path).expect(403)
      }
    }
  })
})

describe('status', () => {
  test('reports the version, database, email and counts', async () => {
    const response = await admin.get('/api/admin/status').expect(200)
    assert.strictEqual(response.body.deploymentMode, 'self-hosted')
    assert.strictEqual(response.body.database.ok, true)
    assert.strictEqual(typeof response.body.database.latencyMs, 'number')
    assert.deepStrictEqual(response.body.email, { configured: false })
    assert.deepStrictEqual(response.body.stripe, { enabled: false, lastWebhookAt: null })
    assert.strictEqual(response.body.errorsLast24h, 0)
    assert.strictEqual(response.body.failedLoginsLast24h, 0)
    assert.ok(response.body.uptimeSeconds >= 0)
  })

  test('shows the last run of a job, and its error', async () => {
    await trackJob('testjob', async () => ({ done: 2 }))
    await assert.rejects(trackJob('failingjob', async () => { throw new Error('boom') }), /boom/)

    const { jobs } = (await admin.get('/api/admin/status').expect(200)).body
    assert.deepStrictEqual(jobs.testjob.result, { done: 2 })
    assert.strictEqual(jobs.testjob.ok, true)
    assert.strictEqual(jobs.failingjob.ok, false)
    assert.strictEqual(jobs.failingjob.error, 'boom')
  })

  test('counts only the last 24 hours', async () => {
    await AuditLog.add({ action: 'error.unhandled' })
    await AuditLog.add({ action: 'error.unhandled' })
    await db('audit_log').insert({ action: 'error.unhandled', created_at: db.raw("now() - interval '2 days'") })

    const response = await admin.get('/api/admin/status').expect(200)
    assert.strictEqual(response.body.errorsLast24h, 2)
  })
})

describe('recording events', () => {
  test('a failed login names an existing account, never what was typed', async () => {
    await api.post('/api/login').send({ login: 'anna', password: 'wrong-password-1' }).expect(401)
    await api.post('/api/login').send({ login: 'maybe-a-password', password: 'wrong-password-2' }).expect(401)

    const [known, unknown] = await recorded('auth.login_failed')
    const anna = await db('users').where({ username: 'anna' }).first()
    assert.strictEqual(known.actor_user_id, anna.id)
    assert.strictEqual(known.details.accountExists, true)
    assert.strictEqual(unknown.actor_user_id, null)
    assert.strictEqual(unknown.details.accountExists, false)

    const everything = JSON.stringify(await db('audit_log').select())
    for (const secret of ['wrong-password-1', 'wrong-password-2', 'maybe-a-password']) {
      assert.ok(!everything.includes(secret), `${secret} must not be stored`)
    }
  })

  test('an unexpected error is recorded with its request id, and the answer stays generic', async () => {
    const failing = express()
    failing.get('/', () => { throw new Error('secret detail') })
    failing.use(middleware.errorHandler)

    const response = await supertest(failing).get('/').expect(500)
    assert.ok(!JSON.stringify(response.body).includes('secret detail'))
    const [event] = await recorded('error.unhandled')
    assert.strictEqual(event.details.message, 'secret detail')
    assert.strictEqual(event.details.path, '/')
  })

  test('every response carries a request id', async () => {
    const response = await api.get('/api/app-info').expect(200)
    assert.match(response.headers['x-request-id'], /^[0-9a-f-]{36}$/)
  })

  test('a database failure while recording does not throw', async (t) => {
    t.mock.method(AuditLog, 'add', async () => { throw new Error('database down') })
    await assert.doesNotReject(events.record('job.failed', { details: { job: 'x' } }))
  })

  test('a flood of one kind of event is capped', async () => {
    for (let i = 0; i < events.MAX_PER_MINUTE + 5; i += 1) await events.record('email.failed')
    assert.strictEqual((await recorded('email.failed')).length, events.MAX_PER_MINUTE)
  })

  test('old events are deleted, other audit actions are kept', async () => {
    const old = db.raw("now() - interval '100 days'")
    await db('audit_log').insert([
      { action: 'job.failed', created_at: old },
      { action: 'auth.login_failed', created_at: old },
      { action: 'support.open', created_at: old },
      { action: 'job.failed' }
    ])

    assert.deepStrictEqual(await events.purgeOld(), { eventsDeleted: 2 })
    const left = (await db('audit_log').orderBy('id')).map((row) => row.action)
    assert.deepStrictEqual(left, ['support.open', 'job.failed'])
  })
})

describe('listing events', () => {
  beforeEach(async () => {
    for (const action of ['auth.login_failed', 'error.unhandled', 'auth.rate_limited', 'support.open', 'job.failed']) {
      await AuditLog.add({ action, details: { n: action } })
    }
  })

  test('lists newest first and pages with nextBefore', async () => {
    const first = (await admin.get('/api/admin/events?limit=2').expect(200)).body
    assert.deepStrictEqual(first.events.map((event) => event.action), ['job.failed', 'support.open'])
    assert.ok(first.nextBefore)

    const second = (await admin.get(`/api/admin/events?limit=2&before=${first.nextBefore}`).expect(200)).body
    assert.deepStrictEqual(second.events.map((event) => event.action), ['auth.rate_limited', 'error.unhandled'])

    const last = (await admin.get(`/api/admin/events?limit=2&before=${second.nextBefore}`).expect(200)).body
    assert.deepStrictEqual(last.events.map((event) => event.action), ['auth.login_failed'])
    assert.strictEqual(last.nextBefore, null)
  })

  test('filters by one action or a family', async () => {
    const one = (await admin.get('/api/admin/events?action=job.failed').expect(200)).body
    assert.deepStrictEqual(one.events.map((event) => event.action), ['job.failed'])

    const family = (await admin.get('/api/admin/events?action=auth.').expect(200)).body
    assert.deepStrictEqual(family.events.map((event) => event.action), ['auth.rate_limited', 'auth.login_failed'])
  })

  test('refuses a bad page marker', async () => {
    await admin.get('/api/admin/events?before=abc').expect(400)
  })
})

// Last: it uses up this address's login tries, so later logins would be refused.
describe('rate limiting', () => {
  test('the login limit is recorded as an event', async () => {
    let status = 401
    for (let attempt = 0; attempt < 15 && status !== 429; attempt += 1) {
      status = (await api.post('/api/login').send({ login: 'anna', password: 'wrong-password' })).status
    }
    assert.strictEqual(status, 429)
    const [event] = await recorded('auth.rate_limited')
    assert.strictEqual(event.details.limiter, 'login')
  })
})
