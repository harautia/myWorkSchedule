// What the admin's service page shows about this running process. Kept in
// memory: it starts over when the server restarts, and the log on stdout has
// the history.
const startedAt = new Date()

const jobRuns = {}

// Runs a background job and notes when it ran, how long it took, and what came
// of it. Returns the result, or null when the job threw (the error is in `error`).
const trackJob = async (name, job) => {
  const started = Date.now()
  const run = { lastRunAt: new Date(started).toISOString(), durationMs: 0, ok: true, result: null, error: null }
  jobRuns[name] = run
  try {
    run.result = await job()
    return run.result
  } catch (error) {
    run.ok = false
    run.error = error.message
    throw error
  } finally {
    run.durationMs = Date.now() - started
  }
}

module.exports = { startedAt, jobRuns, trackJob }
