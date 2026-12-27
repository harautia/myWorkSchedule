// Turns off an account's two-factor login, for someone who lost both their
// phone and their recovery codes (or after SESSION_SECRET was changed, which
// makes stored secrets unreadable). Ends the account's sessions. The person
// logs in with the password again; an admin sets two-factor up again right away.
//
//   npm run reset-2fa -- --username admin
//   docker compose exec app npm run reset-2fa -- --username admin
const db = require('../db/db')
const Users = require('../models/users')
const AuditLog = require('../models/auditLog')

const main = async () => {
  const index = process.argv.indexOf('--username')
  const username = index === -1 ? undefined : process.argv[index + 1]?.trim().toLowerCase()
  if (!username) {
    console.error('Usage: npm run reset-2fa -- --username <username>')
    return 1
  }
  const user = await Users.findByLogin(username)
  if (!user) {
    console.error(`No account with the username or email ${username}.`)
    return 1
  }
  await Users.clearTwoFactor(user.id)
  await AuditLog.add({ action: 'auth.2fa_reset', details: { username: user.username, by: 'command line' } })
  console.log(`Two-factor login is off for ${user.username}; their sessions have ended.`)
  return 0
}

main()
  .then((code) => { process.exitCode = code })
  .catch((error) => { console.error(error.message); process.exitCode = 1 })
  .finally(() => db.destroy())
