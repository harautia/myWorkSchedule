const { test, describe, beforeEach, after } = require('node:test')
const assert = require('node:assert')
const supertest = require('supertest')
const app = require('../app')
const db = require('../db/db')
const config = require('../utils/config')
const totp = require('../utils/totp')
const { twoFactorLimiter } = require('../utils/rateLimiter')
const { resetDb, loginAs, PASSWORD } = require('./helper')

const api = supertest(app)

// User ids start again from 1 in every test, and the limit counts per user.
beforeEach(async () => {
  await resetDb()
  for (let id = 1; id <= 6; id += 1) await twoFactorLimiter.resetKey(`user:${id}`)
})
after(() => db.destroy())

// Codes a few steps apart, so each login in a test uses a newer step than the last.
const codeAt = (secret, offset) => totp.codeFor(secret, totp.stepAt() + offset)

// Sets two-factor login up for the user; returns the secret and recovery codes.
// The setup is confirmed with the previous step, leaving this step and the
// next one for logins.
const enrol = async (username) => {
  const agent = await loginAs(username)
  const { body } = await agent.post('/api/2fa/setup').expect(200)
  const { body: enabled } = await agent.post('/api/2fa/enable').send({ code: codeAt(body.secret, -1) }).expect(200)
  return { agent, secret: body.secret, recoveryCodes: enabled.recoveryCodes }
}

describe('TOTP codes', () => {
  test('match the RFC 6238 test vector', () => {
    const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ' // "12345678901234567890"
    assert.strictEqual(totp.codeFor(secret, totp.stepAt(59000)), '287082')
    assert.strictEqual(totp.codeFor(secret, totp.stepAt(1111111109000)), '081804')
  })

  test('accept the neighbouring steps but not older ones', () => {
    const secret = totp.generateSecret()
    const now = Date.now()
    assert.ok(totp.matchingStep(secret, totp.codeFor(secret, totp.stepAt(now) - 1), now))
    assert.strictEqual(totp.matchingStep(secret, totp.codeFor(secret, totp.stepAt(now) - 3), now), null)
    assert.strictEqual(totp.matchingStep(secret, 'abcdef', now), null)
  })

  test('the stored secret is encrypted and can be read back', () => {
    const secret = totp.generateSecret()
    const stored = totp.encryptSecret(secret)
    assert.ok(!stored.includes(secret))
    assert.strictEqual(totp.decryptSecret(stored), secret)
    assert.strictEqual(totp.decryptSecret('garbage'), null)
  })
})

describe('setting up and logging in with two-factor', () => {
  test('after the password, a code is needed, and the challenge alone opens nothing', async () => {
    const { secret } = await enrol('anna')

    const agent = supertest.agent(app)
    const first = await agent.post('/api/login').send({ login: 'anna', password: PASSWORD }).expect(200)
    assert.deepStrictEqual(first.body, { twoFactorRequired: true })
    await agent.get('/api/me').expect(401)
    await agent.get('/api/employees').expect(401)

    await agent.post('/api/login/2fa').send({ code: '000000' }).expect(401)
    const done = await agent.post('/api/login/2fa').send({ code: codeAt(secret, 0) }).expect(200)
    assert.strictEqual(done.body.username, 'anna')
    await agent.get('/api/me').expect(200)
  })

  test('a code works once', async () => {
    const { secret } = await enrol('anna')
    const code = codeAt(secret, 0)
    const login = async () => {
      const agent = supertest.agent(app)
      await agent.post('/api/login').send({ login: 'anna', password: PASSWORD }).expect(200)
      return agent.post('/api/login/2fa').send({ code })
    }
    assert.strictEqual((await login()).status, 200)
    assert.strictEqual((await login()).status, 401)
  })

  test('a recovery code works once', async () => {
    const { recoveryCodes } = await enrol('anna')
    const login = async (code) => {
      const agent = supertest.agent(app)
      await agent.post('/api/login').send({ login: 'anna', password: PASSWORD }).expect(200)
      return agent.post('/api/login/2fa').send({ code })
    }
    assert.strictEqual((await login(recoveryCodes[0])).status, 200)
    assert.strictEqual((await login(recoveryCodes[0])).status, 401)
    assert.strictEqual((await login(recoveryCodes[1].toUpperCase())).status, 200)
  })

  test('without a challenge, or with a wrong password, there is no second step', async () => {
    await enrol('anna')
    await api.post('/api/login/2fa').send({ code: '123456' }).expect(401)
    const agent = supertest.agent(app)
    await agent.post('/api/login').send({ login: 'anna', password: 'wrong-password' }).expect(401)
    await agent.post('/api/login/2fa').send({ code: '123456' }).expect(401)
  })

  test('setup needs a right code, and the secret is not kept in the clear', async () => {
    const agent = await loginAs('anna')
    const { body } = await agent.post('/api/2fa/setup').expect(200)
    assert.match(body.otpauthUrl, /^otpauth:\/\/totp\//)
    await agent.post('/api/2fa/enable').send({ code: '000000' }).expect(400)
    assert.strictEqual((await agent.get('/api/2fa').expect(200)).body.enabled, false)

    const row = await db('users').where({ username: 'anna' }).first()
    assert.ok(!row.totp_secret.includes(body.secret))
    await api.post('/api/login').send({ login: 'anna', password: PASSWORD }).expect(200)
  })

  test('turning it off needs the password and a code, and ends other sessions', async () => {
    const { agent, secret } = await enrol('anna')
    const other = supertest.agent(app)
    await other.post('/api/login').send({ login: 'anna', password: PASSWORD }).expect(200)
    await other.post('/api/login/2fa').send({ code: codeAt(secret, 0) }).expect(200)

    await agent.post('/api/2fa/disable').send({ password: 'wrong-password', code: codeAt(secret, 1) }).expect(401)
    await agent.post('/api/2fa/disable').send({ password: PASSWORD, code: codeAt(secret, 1) }).expect(200)

    await other.get('/api/me').expect(401)
    await agent.get('/api/me').expect(200)
    const login = await api.post('/api/login').send({ login: 'anna', password: PASSWORD }).expect(200)
    assert.strictEqual(login.body.username, 'anna')
  })

  test('the reset command turns it off', async () => {
    await enrol('anna')
    const { execFile } = require('node:child_process')
    const path = require('node:path')
    const { promisify } = require('node:util')
    await promisify(execFile)(process.execPath, [path.join(__dirname, '../scripts/reset2fa.js'), '--username', 'anna'], {
      env: { ...process.env, NODE_ENV: 'test' }
    })
    const login = await api.post('/api/login').send({ login: 'anna', password: PASSWORD }).expect(200)
    assert.strictEqual(login.body.username, 'anna')
  })
})

describe('required for platform admins', () => {
  beforeEach(() => { config.REQUIRE_ADMIN_2FA = true })
  after(() => { config.REQUIRE_ADMIN_2FA = false })

  test('until it is set up, an admin reaches nothing but the setup', async () => {
    const agent = await loginAs('admin')
    const me = await agent.get('/api/me').expect(200)
    assert.strictEqual(me.body.twoFactorRequired, true)
    assert.strictEqual(me.body.twoFactorEnabled, false)

    const refused = await agent.get('/api/admin/bars').expect(403)
    assert.strictEqual(refused.body.twoFactorSetupRequired, true)
    await agent.post('/api/admin/support').send({ barId: 1, reason: 'test' }).expect(403)
    await agent.get('/api/2fa').expect(200)
  })

  test('after the setup the admin works, and can no longer turn it off', async () => {
    const agent = await loginAs('admin')
    const { body } = await agent.post('/api/2fa/setup').expect(200)
    await agent.post('/api/2fa/enable').send({ code: codeAt(body.secret, -1) }).expect(200)

    await agent.get('/api/admin/bars').expect(200)
    await agent.post('/api/2fa/disable').send({ password: PASSWORD, code: codeAt(body.secret, 0) }).expect(403)

    const again = supertest.agent(app)
    assert.deepStrictEqual((await again.post('/api/login').send({ login: 'admin', password: PASSWORD }).expect(200)).body, { twoFactorRequired: true })
    await again.post('/api/login/2fa').send({ code: codeAt(body.secret, 0) }).expect(200)
    await again.get('/api/admin/bars').expect(200)
  })

  test('managers are not required to use it', async () => {
    const agent = await loginAs('anna')
    const me = await agent.get('/api/me').expect(200)
    assert.strictEqual(me.body.twoFactorRequired, false)
    await agent.get('/api/employees').expect(200)
  })
})

// Last: it uses up this account's wrong-code tries.
describe('wrong codes', () => {
  test('are limited per account, even for the right code afterwards', async () => {
    const { secret } = await enrol('mikko')
    const agent = supertest.agent(app)
    await agent.post('/api/login').send({ login: 'mikko', password: PASSWORD }).expect(200)
    let status = 401
    for (let attempt = 0; attempt < 8 && status !== 429; attempt += 1) {
      status = (await agent.post('/api/login/2fa').set('X-Forwarded-For', `10.1.0.${attempt + 1}`).send({ code: '000000' })).status
    }
    assert.strictEqual(status, 429)
    await agent.post('/api/login/2fa').set('X-Forwarded-For', '10.1.9.9').send({ code: codeAt(secret, 0) }).expect(429)
  })
})
