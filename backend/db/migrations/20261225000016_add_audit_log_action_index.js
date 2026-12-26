// The admin's service page counts and lists events by action (failed logins,
// errors) and the retention job deletes old ones by action and age.
exports.up = (knex) =>
  knex.schema.alterTable('audit_log', (table) => {
    table.index(['action', 'created_at'])
  })

exports.down = (knex) =>
  knex.schema.alterTable('audit_log', (table) => {
    table.dropIndex(['action', 'created_at'])
  })
