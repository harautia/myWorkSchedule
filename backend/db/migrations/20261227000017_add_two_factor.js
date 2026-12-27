// Two-factor login with an authenticator app (TOTP, spec AUTH-05). The secret
// is stored encrypted. totp_enabled_at stays empty while someone is still
// setting it up. totp_last_step is the last 30-second step accepted, so a code
// can't be used twice. The recovery codes are stored as hashes.
exports.up = (knex) =>
  knex.schema.alterTable('users', (table) => {
    table.text('totp_secret')
    table.timestamp('totp_enabled_at', { useTz: true })
    table.bigInteger('totp_last_step')
    table.jsonb('totp_recovery_hashes').notNullable().defaultTo('[]')
  })

exports.down = (knex) =>
  knex.schema.alterTable('users', (table) => {
    table.dropColumns('totp_secret', 'totp_enabled_at', 'totp_last_step', 'totp_recovery_hashes')
  })
