const db = require('../db/db')
const { ADMIN, MANAGER, EMPLOYEE } = require('../utils/groups')

// Roles in a bar (memberships.role). The owner is also a manager.
const OWNER = 'owner'
const MANAGER_ROLES = [OWNER, 'manager']

// The groups the rest of the app checks, from the admin flag and the role in
// the current bar.
const groupsOf = (isAdmin, role) => {
  const groups = isAdmin ? [ADMIN] : []
  if (MANAGER_ROLES.includes(role)) groups.push(MANAGER)
  else if (role) groups.push(EMPLOYEE)
  return groups
}

const toUser = (row) => ({
  id: row.id,
  username: row.username,
  email: row.email,
  name: row.name,
  groups: groupsOf(row.is_admin, row.role),
  role: row.role ?? null,
  barId: row.bar_id ?? null,
  barName: row.bar_name ?? null,
  organizationId: row.organization_id ?? null,
  employeeId: row.employee_id ?? null,
  // An account without email has nothing to verify.
  emailVerified: !row.email || Boolean(row.email_verified_at),
  twoFactorEnabled: Boolean(row.totp_enabled_at),
  // The organization's subscription on the hosted service; null when
  // self-hosting (and for bars the platform admin created).
  subscriptionStatus: row.subscription_status ?? null
})

// A user's memberships joined with their bars, the oldest first.
const membershipsQuery = (conn = db) =>
  conn('memberships')
    .join('bars', 'bars.id', 'memberships.bar_id')
    .orderBy([{ column: 'memberships.created_at' }, { column: 'memberships.bar_id' }])

// Accounts of one bar (users joined with their membership there).
const barAccountsQuery = (barId, conn = db) =>
  conn('memberships')
    .join('users', 'users.id', 'memberships.user_id')
    .where('memberships.bar_id', barId)

// Includes the password hash; only for checking a login.
const findByUsername = (username) =>
  db('users').where({ username: username.toLowerCase() }).first()

// For logging in: an email address (contains @) or a username. Includes the
// password hash.
const findByLogin = (login) => {
  const value = login.trim().toLowerCase()
  return db('users').where(value.includes('@') ? { email: value } : { username: value }).first()
}

const findById = (id) => db('users').where({ id }).first()

const findByEmail = (email) => db('users').where({ email: email.trim().toLowerCase() }).first()

const usernameTaken = async (username, conn = db) =>
  Boolean(await conn('users').where({ username: username.toLowerCase() }).first('id'))

const emailTaken = async (email, conn = db) =>
  Boolean(await conn('users').where({ email: email.trim().toLowerCase() }).first('id'))

// Where a username is in use: { barName } (null for accounts without a bar,
// e.g. admins), or null when the username is free.
const findUsernameOwner = async (username) => {
  const user = await db('users').where({ username: username.toLowerCase() }).first('id')
  if (!user) return null
  const membership = await membershipsQuery().where('memberships.user_id', user.id).first('bars.name as bar_name')
  return { barName: membership?.bar_name ?? null }
}

// The user as the rest of the app sees it, plus sessionVersion for checking
// that a session is still valid and lastSeenAt. The current bar is the one
// the user joined first; switching between several bars comes later (spec
// TEN-04).
const getSessionUser = async (id, conn = db) => {
  const row = await conn('users').where({ id }).first()
  if (!row) return null

  const membership = await membershipsQuery(conn)
    .join('organizations', 'organizations.id', 'bars.organization_id')
    .where('memberships.user_id', id)
    .first('memberships.*', 'bars.name as bar_name', 'bars.organization_id', 'organizations.subscription_status')
  return {
    ...toUser({ ...row, ...membership, id: row.id }),
    sessionVersion: row.session_version,
    lastSeenAt: row.last_seen_at
  }
}

// The logged-in user: { id, username, email, name, groups, role, barId,
// barName, organizationId, employeeId, emailVerified, subscriptionStatus }
const getById = async (id) => {
  const user = await getSessionUser(id)
  if (!user) return null
  const { sessionVersion, lastSeenAt, ...rest } = user
  return rest
}

// How often last_seen_at is written: once an hour is enough for "active".
const SEEN_INTERVAL_MS = 60 * 60 * 1000

const markSeen = async (id, lastSeenAt) => {
  if (lastSeenAt && Date.now() - lastSeenAt.getTime() < SEEN_INTERVAL_MS) return
  await db('users').where({ id }).update({ last_seen_at: db.fn.now() })
}

const toAccount = (row) => ({
  username: row.username,
  email: row.email,
  groups: groupsOf(row.is_admin, row.role),
  role: row.role
})

// Accounts of one bar: { employeeId -> { username, email, groups, role } } for
// the accounts that are linked to an employee.
const accountsByEmployee = async (barId) => {
  const rows = await barAccountsQuery(barId)
    .whereNotNull('memberships.employee_id')
    .select('users.*', 'memberships.role', 'memberships.employee_id')
  return new Map(rows.map((row) => [row.employee_id, toAccount(row)]))
}

// The account linked to one employee: { id, username, email, groups, role }, or null.
const findByEmployee = async (barId, employeeId, conn = db) => {
  const row = await barAccountsQuery(barId, conn)
    .where('memberships.employee_id', employeeId)
    .first('users.*', 'memberships.role')
  return row ? { id: row.id, ...toAccount(row) } : null
}

// Whether an employee (in any bar) already has a login account.
const employeeHasAccount = async (employeeId, conn = db) =>
  Boolean(await conn('memberships').where({ employee_id: employeeId }).first('user_id'))

// Admin view of every account in a bar, with the employee it is linked to.
const listByBar = async (barId) => {
  const rows = await barAccountsQuery(barId)
    .leftJoin('employees', 'employees.id', 'memberships.employee_id')
    .orderBy('users.name')
    .select(
      'users.*',
      'memberships.role',
      'memberships.employee_id',
      'employees.name as employee_name',
      'employees.role as employee_role'
    )
  return rows.map((row) => ({
    id: row.id,
    username: row.username,
    email: row.email,
    name: row.name,
    groups: groupsOf(row.is_admin, row.role),
    role: row.role,
    employee: row.employee_id ? { id: row.employee_id, name: row.employee_name, role: row.employee_role } : null,
    createdAt: row.created_at.toISOString()
  }))
}

const findInBar = async (barId, id) => (await listByBar(barId)).find((user) => user.id === id) ?? null

// An account needs a username, an email, or both. A bar account has a barId
// and a role ('owner', 'manager' or 'employee'); a platform admin has
// isAdmin and no bar. An email given by an admin or a manager, or reached
// through an invitation link, counts as verified; sign-up passes
// emailVerified: false and sends a verification link.
const create = async ({ barId = null, role = null, isAdmin = false, username, email, name, passwordHash, employeeId = null, emailVerified = true }, conn = db) => {
  const [row] = await conn('users')
    .insert({
      username: username ? username.toLowerCase() : null,
      email: email ? email.trim().toLowerCase() : null,
      email_verified_at: email && emailVerified ? conn.fn.now() : null,
      name,
      password_hash: passwordHash,
      is_admin: isAdmin
    })
    .returning('id')
  if (barId) {
    await conn('memberships').insert({ user_id: row.id, bar_id: barId, role, employee_id: employeeId })
  }
  return row.id
}

// Changes the name, email and/or password. A new password also ends old
// sessions. An empty email removes it (if the account has a username). Only
// admins and managers change emails, so a new one counts as verified.
const update = async (id, { name, email, passwordHash }, conn = db) => {
  const changes = {}
  if (name !== undefined) changes.name = name
  if (email !== undefined) {
    changes.email = email ? email.trim().toLowerCase() : null
    changes.email_verified_at = email ? conn.fn.now() : null
  }
  if (passwordHash !== undefined) {
    changes.password_hash = passwordHash
    changes.session_version = conn.raw('session_version + 1')
  }
  if (Object.keys(changes).length) await conn('users').where({ id }).update(changes)
}

// Invalidates every session of the user (logout). Only when `version` is still
// the current one, so a stale copy of a cookie can't sign the user out again.
const revokeSessions = (id, version) => db('users').where({ id, session_version: version }).increment('session_version', 1)

// --- Two-factor login (utils/totp.js) ---

const twoFactorOf = (id) =>
  db('users').where({ id }).first('totp_secret', 'totp_enabled_at', 'totp_last_step', 'totp_recovery_hashes')

// Stores a new secret that isn't active until confirmed with a code.
const startTwoFactor = (id, encryptedSecret) =>
  db('users').where({ id }).whereNull('totp_enabled_at').update({
    totp_secret: encryptedSecret, totp_last_step: null, totp_recovery_hashes: JSON.stringify([])
  })

const enableTwoFactor = (id, step, recoveryHashes) =>
  db('users').where({ id }).whereNull('totp_enabled_at').update({
    totp_enabled_at: db.fn.now(), totp_last_step: step, totp_recovery_hashes: JSON.stringify(recoveryHashes)
  })

// Turns it off, and ends the account's sessions.
const clearTwoFactor = (id) =>
  db('users').where({ id }).update({
    totp_secret: null, totp_enabled_at: null, totp_last_step: null, totp_recovery_hashes: JSON.stringify([]),
    session_version: db.raw('session_version + 1')
  })

// Accepts the step only if it is newer than the last one used, so a code
// works once. True when accepted.
const useTwoFactorStep = async (id, step) =>
  (await db('users').where({ id }).andWhere((q) => q.whereNull('totp_last_step').orWhere('totp_last_step', '<', step))
    .update({ totp_last_step: step })) === 1

// Uses up a recovery code (its hash). True when it was there.
const useRecoveryCode = async (id, hash) => {
  const row = await db('users').where({ id }).first('totp_recovery_hashes')
  const hashes = row?.totp_recovery_hashes ?? []
  if (!hashes.includes(hash)) return false
  const left = hashes.filter((value) => value !== hash)
  // Only if nobody used it in between.
  return (await db('users').where({ id }).whereRaw('totp_recovery_hashes = ?::jsonb', [JSON.stringify(hashes)])
    .update({ totp_recovery_hashes: JSON.stringify(left) })) === 1
}

// Marks the email verified, if it is still the account's email.
const markEmailVerified = (id, email, conn = db) =>
  conn('users').where({ id, email }).update({ email_verified_at: conn.fn.now() })

// Deletes accounts that no longer belong to any bar (admins excepted), e.g.
// after their bar was deleted.
const removeWithoutBar = (userIds, conn = db) =>
  conn('users')
    .whereIn('id', userIds)
    .where({ is_admin: false })
    .whereNotExists(conn('memberships').whereRaw('memberships.user_id = users.id'))
    .del()

// Takes the user out of a bar. The account itself is deleted when it has no
// other bar left. When the owner leaves, the bar's oldest remaining manager
// becomes the owner. Run inside a transaction.
const removeFromBar = async (barId, userId, conn) => {
  const [membership] = await conn('memberships').where({ bar_id: barId, user_id: userId }).del().returning('role')
  await removeWithoutBar([userId], conn)
  if (membership?.role !== OWNER) return

  const next = await conn('memberships')
    .where({ bar_id: barId, role: 'manager' })
    .orderBy([{ column: 'created_at' }, { column: 'user_id' }])
    .first('user_id')
  if (next) await conn('memberships').where({ bar_id: barId, user_id: next.user_id }).update({ role: OWNER })
}

// Owners and managers of a bar.
const countManagers = async (barId) => {
  const [{ count }] = await db('memberships')
    .where({ bar_id: barId })
    .whereIn('role', MANAGER_ROLES)
    .count('* as count')
  return Number(count)
}

module.exports = {
  findByUsername,
  findByLogin,
  findByEmail,
  findById,
  emailTaken,
  usernameTaken,
  findUsernameOwner,
  getSessionUser,
  getById,
  markSeen,
  revokeSessions,
  twoFactorOf,
  startTwoFactor,
  enableTwoFactor,
  clearTwoFactor,
  useTwoFactorStep,
  useRecoveryCode,
  accountsByEmployee,
  findByEmployee,
  employeeHasAccount,
  listByBar,
  findInBar,
  create,
  update,
  markEmailVerified,
  removeWithoutBar,
  removeFromBar,
  countManagers
}
