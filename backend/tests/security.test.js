// Security measures from the review in docs/security-review.md.
const { test, describe, beforeEach, after } = require('node:test')
const assert = require('node:assert')
const supertest = require('supertest')
const app = require('../app')
const db = require('../db/db')
const { resetDb, loginAs } = require('./helper')

const api = supertest(app)
const NEWLINE = String.fromCharCode(10)

beforeEach(resetDb)

after(() => db.destroy())

describe('headers', () => {
  test('a strict Content Security Policy, allowing only Turnstile from outside', async () => {
    const response = await api.get('/api/health').expect(200)
    const policy = response.headers['content-security-policy']
    assert.match(policy, /default-src 'self'/)
    assert.match(policy, /script-src 'self' https:\/\/challenges\.cloudflare\.com/)
    assert.match(policy, /frame-ancestors 'none'/)
    assert.match(policy, /object-src 'none'/)
    assert.doesNotMatch(policy, /unsafe-inline|unsafe-eval/)
  })

  test('the usual helmet headers are there', async () => {
    const response = await api.get('/api/health').expect(200)
    assert.strictEqual(response.headers['x-content-type-options'], 'nosniff')
    assert.strictEqual(response.headers['x-powered-by'], undefined)
  })
})

describe('input', () => {
  test('names with line breaks are refused (they could reach email headers)', async () => {
    const anna = await loginAs('anna')
    await anna.post('/api/employees').send({ name: `Kalle${NEWLINE}Bcc: x@example.com`, email: 'kalle@example.com' }).expect(400)
    await anna.put('/api/bar').send({
      name: `Own Bar${NEWLINE}X`, timezone: 'Europe/Helsinki', opensAt: '10:00', closesAt: '04:00'
    }).expect(400)
  })

  test('the session cookie is httpOnly and SameSite', async () => {
    const response = await api.post('/api/login').send({ login: 'anna', password: 'test-password' }).expect(200)
    const cookie = response.headers['set-cookie'][0]
    assert.match(cookie, /HttpOnly/)
    assert.match(cookie, /SameSite=Lax/)
  })
})

describe('password policy', () => {
  const { passwordError } = require('../utils/validation')

  test('needs at least 10 characters', () => {
    assert.match(passwordError('abc123XYZ'), /at least 10/)
    assert.match(passwordError(undefined), /at least 10/)
    assert.strictEqual(passwordError('correct horse'), null)
  })

  test('refuses common and trivial passwords, also with digits or symbols added', () => {
    for (const weak of ['password', 'Password1234', 'QWERTYUIOP', 'welcome123!', 'aaaaaaaaaaaa', '1212121212']) {
      const password = weak.length < 10 ? weak.padEnd(10, '1') : weak
      assert.match(passwordError(password), /too easy to guess/, password)
    }
  })

  test('accepts ordinary passphrases and generated passwords', () => {
    assert.strictEqual(passwordError('test-password'), null)
    assert.strictEqual(passwordError('Zk7#mQ2vL9xR4t'), null)
  })

  test('is enforced when a manager creates an account', async () => {
    const anna = await loginAs('anna')
    const account = { name: 'Kalle', username: 'kalle' }
    const response = await anna.post('/api/employees').send({ ...account, password: 'Password1234' }).expect(400)
    assert.match(response.body.error, /too easy to guess/)
    await anna.post('/api/employees').send({ ...account, password: 'Zk7#mQ2vL9xR4t' }).expect(201)
  })
})
