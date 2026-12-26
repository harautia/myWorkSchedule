const app = require('./app')
const db = require('./db/db')
const config = require('./utils/config')
const logger = require('./utils/logger')
const billing = require('./utils/billing')
const deletion = require('./utils/deletion')
const events = require('./utils/events')
const { trackJob } = require('./utils/status')
const crashHandlers = require('./utils/crashHandlers')

const HOURLY_JOB_INTERVAL_MS = 60 * 60 * 1000

crashHandlers.install()

const start = async () => {
  // Refuse to start with settings that are unsafe or can't work.
  const problems = config.problems()
  if (problems.length) {
    problems.forEach((problem) => logger.error({ problem }, 'configuration error'))
    process.exit(1)
  }

  if (config.MIGRATE_ON_START) {
    const [, applied] = await db.migrate.latest()
    if (applied.length) logger.info({ migrations: applied }, 'applied database migrations')
  }

  // The hourly jobs: the hosted service's billing (locking bars after their
  // read-only period, the trial and deletion reminders), then deleting bars
  // whose deletion date has passed (every copy), then old events.
  const runHourlyJobs = async () => {
    const jobs = [['billing', billing.runJobs], ['deletion', deletion.runJobs], ['events', events.purgeOld]]
    for (const [name, job] of jobs) {
      try {
        const done = await trackJob(name, job)
        if (Object.values(done).some(Boolean)) logger.info({ job: name, done }, 'job finished')
      } catch (error) {
        logger.error({ err: error, job: name }, 'job failed')
        await events.record('job.failed', { details: { job: name, message: String(error.message).slice(0, 300) } })
      }
    }
  }
  runHourlyJobs()
  setInterval(runHourlyJobs, HOURLY_JOB_INTERVAL_MS).unref()

  // Express 5 passes listen errors (e.g. port already in use) to the callback.
  const server = app.listen(config.PORT, (error) => {
    if (error) throw error
    logger.info({ port: config.PORT, mode: config.DEPLOYMENT_MODE }, 'myWorkSchedule running')
  })

  // Docker and most hosts send SIGTERM to stop; finish open requests first.
  const shutdown = (signal) => {
    logger.info({ signal }, 'shutting down')
    server.close(() => db.destroy().then(() => process.exit(0)))
  }
  process.on('SIGTERM', () => shutdown('SIGTERM'))
  process.on('SIGINT', () => shutdown('SIGINT'))
}

start().catch((error) => {
  logger.fatal({ err: error }, 'failed to start')
  process.exit(1)
})
