const db = require('../db/db')

// Security, admin and billing events (spec SEC-06, ADM-02): who did what, where.
// action: e.g. 'support.open'; details: anything worth keeping, as JSON.
const add = ({ action, actorUserId = null, organizationId = null, barId = null, details = {} }, conn = db) =>
  conn('audit_log').insert({
    action,
    actor_user_id: actorUserId,
    organization_id: organizationId,
    bar_id: barId,
    details: JSON.stringify(details)
  })

// The newest events of a bar first.
const listByBar = async (barId, limit = 50) => {
  const rows = await db('audit_log')
    .leftJoin('users', 'users.id', 'audit_log.actor_user_id')
    .where('audit_log.bar_id', barId)
    .orderBy('audit_log.created_at', 'desc')
    .orderBy('audit_log.id', 'desc')
    .limit(limit)
    .select('audit_log.*', 'users.name as actor_name')
  return rows.map((row) => ({
    id: row.id,
    action: row.action,
    actorName: row.actor_name ?? null,
    details: row.details,
    createdAt: row.created_at.toISOString()
  }))
}

// Events of all bars, newest first, for the platform admin. `before` is the id of
// the last event of the previous page; `action` filters ('auth.' matches a
// whole family).
const listAll = async ({ action = '', before = null, limit = 50 } = {}) => {
  const query = db('audit_log')
    .leftJoin('users', 'users.id', 'audit_log.actor_user_id')
    .leftJoin('bars', 'bars.id', 'audit_log.bar_id')
    .orderBy('audit_log.id', 'desc')
    .limit(limit + 1)
    .select('audit_log.*', 'users.name as actor_name', 'bars.name as bar_name')
  if (action.endsWith('.')) query.where('audit_log.action', 'like', `${action.replace(/[\\%_]/g, '\\$&')}%`)
  else if (action) query.where('audit_log.action', action)
  if (before) query.where('audit_log.id', '<', before)

  const rows = await query
  const events = rows.slice(0, limit).map((row) => ({
    id: row.id,
    action: row.action,
    actorName: row.actor_name ?? null,
    barId: row.bar_id,
    barName: row.bar_name ?? null,
    details: row.details,
    createdAt: row.created_at.toISOString()
  }))
  return { events, nextBefore: rows.length > limit ? events[events.length - 1].id : null }
}

// How many events of these actions happened in the last `hours`.
const countRecent = async (actions, hours = 24) => {
  const [{ count }] = await db('audit_log')
    .whereIn('action', actions)
    .where('created_at', '>', db.raw('now() - make_interval(hours => ?)', [hours]))
    .count({ count: '*' })
  return Number(count)
}

const purgeOlderThan = (actions, days) =>
  db('audit_log')
    .whereIn('action', actions)
    .where('created_at', '<', db.raw('now() - make_interval(days => ?)', [days]))
    .del()

module.exports = { add, listByBar, listAll, countRecent, purgeOlderThan }
