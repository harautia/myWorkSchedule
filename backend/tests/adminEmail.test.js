const { test, beforeEach, after } = require('node:test')
const assert = require('node:assert')
const supertest = require('supertest')
const app = require('../app')
const db = require('../db/db')
const config = require('../utils/config')
const { accountPasswordLimiter } = require('../utils/rateLimiter')
const { resetDb, loginAs, PASSWORD } = require('./helper')

// User ids start again from 1 in every test, and the limit counts per user.
beforeEach(async () => {
  await resetDb()
  for (let id = 1; id <= 6; id += 1) await accountPasswordLimiter.resetKey(`user:${id}`)
})
after(() => db.destroy())

const EMAIL = 'boss@example.com'

test('an admin without an email sets one, changes it and logs in with it', async () => {
  const admin = await loginAs('admin')
  assert.strictEqual((await admin.get('/api/me').expect(200)).body.email, null)

  const saved = await admin.put('/api/me/email').send({ email: ' Boss@Example.com ', password: PASSWORD }).expect(200)
  assert.deepStrictEqual(saved.body, { email: EMAIL })
  assert.strictEqual((await admin.get('/api/me').expect(200)).body.email, EMAIL)

  await admin.put('/api/me/email').send({ email: 'new@example.com', password: PASSWORD }).expect(200)
  await supertest(app).post('/api/login').send({ login: 'new@example.com', password: PASSWORD }).expect(200)
  await supertest(app).post('/api/login').send({ login: EMAIL, password: PASSWORD }).expect(401)
  await supertest(app).post('/api/login').send({ login: 'admin', password: PASSWORD }).expect(200)

  const [{ count }] = await db('audit_log').where({ action: 'auth.email_changed' }).count({ count: '*' })
  assert.strictEqual(Number(count), 2)
})

test('the password is needed, and wrong ones are limited', async () => {
  const admin = await loginAs('admin')
  await admin.put('/api/me/email').send({ email: EMAIL }).expect(400)
  for (let i = 0; i < 5; i += 1) await admin.put('/api/me/email').send({ email: EMAIL, password: 'wrong' }).expect(403)
  await admin.put('/api/me/email').send({ email: EMAIL, password: PASSWORD }).expect(429)
  assert.strictEqual((await admin.get('/api/me').expect(200)).body.email, null)
})

test('refuses an invalid or empty email and one that is in use', async () => {
  await db('users').where({ username: 'anna' }).update({ email: 'anna@example.com' })
  const admin = await loginAs('admin')
  await admin.put('/api/me/email').send({ email: 'boss', password: PASSWORD }).expect(400)
  await admin.put('/api/me/email').send({ email: '', password: PASSWORD }).expect(400)
  await admin.put('/api/me/email').send({ email: 'Anna@example.com', password: PASSWORD }).expect(409)
})

test('is only for admins who are logged in and have two-factor login', async () => {
  const change = { email: EMAIL, password: PASSWORD }
  await supertest(app).put('/api/me/email').send(change).expect(401)
  for (const username of ['anna', 'mikko']) {
    await (await loginAs(username)).put('/api/me/email').send(change).expect(403)
  }

  const admin = await loginAs('admin')
  config.REQUIRE_ADMIN_2FA = true
  try {
    const refused = await admin.put('/api/me/email').send(change).expect(403)
    assert.strictEqual(refused.body.twoFactorSetupRequired, true)
  } finally {
    config.REQUIRE_ADMIN_2FA = false
  }
})
