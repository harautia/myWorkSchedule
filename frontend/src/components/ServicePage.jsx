import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import adminService from '../services/admin'

const FILTERS = ['', 'auth.', 'error.', 'job.', 'email.', 'stripe.', 'support.']

// The platform admin's view of the running service: whether it is healthy, what
// the background jobs did, and the events worth a look (failed logins, errors).
const ServicePage = () => {
  const { t, i18n } = useTranslation()
  const [status, setStatus] = useState(null)
  const [failed, setFailed] = useState(false)
  const [action, setAction] = useState('')
  const [events, setEvents] = useState(null)
  const [nextBefore, setNextBefore] = useState(null)

  const locale = i18n.language === 'fi' ? 'fi-FI' : 'en-GB'
  const time = (value) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))

  // Fetching only: the state is reset by the handlers below, not here.
  const fetchStatus = useCallback(() => {
    adminService.getStatus().then(setStatus).catch(() => setFailed(true))
  }, [])
  const fetchEvents = useCallback((filter) => {
    adminService.getEvents({ action: filter }).then((page) => {
      setEvents(page.events)
      setNextBefore(page.nextBefore)
    }).catch(() => setEvents([]))
  }, [])

  useEffect(fetchStatus, [fetchStatus])
  useEffect(() => fetchEvents(action), [fetchEvents, action])

  const refresh = () => {
    setFailed(false)
    setStatus(null)
    setEvents(null)
    fetchStatus()
    fetchEvents(action)
  }

  const changeFilter = (filter) => {
    setEvents(null)
    setAction(filter)
  }

  const loadMore = async () => {
    const page = await adminService.getEvents({ action, before: nextBefore })
    setEvents((current) => [...current, ...page.events])
    setNextBefore(page.nextBefore)
  }

  const uptime = (seconds) => {
    const days = Math.floor(seconds / 86400)
    const hours = Math.floor((seconds % 86400) / 3600)
    const minutes = Math.floor((seconds % 3600) / 60)
    if (days) return `${t('service.days', { count: days })} ${t('service.hours', { count: hours })}`
    if (hours) return `${t('service.hours', { count: hours })} ${t('service.minutes', { count: minutes })}`
    return t('service.minutes', { count: minutes })
  }

  const describe = (event) =>
    t(`service.actions.${event.action}`, {
      defaultValue: t(`support.actions.${event.action}`, { defaultValue: event.action, ...event.details }),
      ...event.details
    })

  return (
    <>
      <section className="card" aria-label={t('service.overview')}>
        <div className="page-heading">
          <h2 className="card-title">{t('service.title')}</h2>
          <button type="button" className="btn btn-nav" onClick={refresh}>
            {t('service.refresh')}
          </button>
        </div>
        {failed && <p className="form-error" role="alert">{t('service.loadFailed')}</p>}
        {!status && !failed && <p className="page-note">{t('app.loading')}</p>}
        {status && (
          <dl className="status-list">
            <dt>{t('service.version')}</dt>
            <dd>{status.version} ({status.deploymentMode}, Node {status.node.replace(/^v/, '')})</dd>
            <dt>{t('service.uptime')}</dt>
            <dd>{uptime(status.uptimeSeconds)} <span className="field-hint">({t('service.startedAt')} {time(status.startedAt)})</span></dd>
            <dt>{t('service.database')}</dt>
            <dd className={status.database.ok ? undefined : 'form-error'}>
              {status.database.ok ? t('service.databaseOk', { ms: status.database.latencyMs }) : t('service.databaseDown')}
            </dd>
            <dt>{t('service.email')}</dt>
            <dd>{status.email.configured ? t('service.emailOn') : t('service.emailOff')}</dd>
            <dt>{t('service.stripe')}</dt>
            <dd>
              {!status.stripe.enabled && t('service.stripeOff')}
              {status.stripe.enabled && !status.stripe.lastWebhookAt && t('service.stripeNone')}
              {status.stripe.enabled && status.stripe.lastWebhookAt && t('service.stripeLast', { time: time(status.stripe.lastWebhookAt) })}
            </dd>
            <dt>{t('service.errors')}</dt>
            <dd>{status.errorsLast24h ?? '–'}</dd>
            <dt>{t('service.failedLogins')}</dt>
            <dd>{status.failedLoginsLast24h ?? '–'}</dd>
          </dl>
        )}
      </section>

      {status && (
        <section className="card" aria-label={t('service.jobs')}>
          <h3 className="card-title">{t('service.jobs')}</h3>
          {Object.keys(status.jobs).length === 0 && <p className="page-note">{t('service.jobsNone')}</p>}
          <ul className="audit-log">
            {Object.entries(status.jobs).map(([name, job]) => (
              <li key={name}>
                <strong>{t(`service.jobNames.${name}`, { defaultValue: name })}</strong>{' '}
                {t('service.jobRan', { time: time(job.lastRunAt), ms: job.durationMs })}{' – '}
                {job.ok ? t('service.jobOk') : <span className="form-error">{t('service.jobFailed', { error: job.error })}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card" aria-label={t('service.events')}>
        <h3 className="card-title">{t('service.events')}</h3>
        <p className="field-hint">{t('service.eventsHint')}</p>
        <label className="form-field">
          {t('service.filter')}
          <select value={action} onChange={(event) => changeFilter(event.target.value)}>
            {FILTERS.map((filter) => (
              <option key={filter} value={filter}>{t(`service.filters.${filter}`)}</option>
            ))}
          </select>
        </label>
        {events === null && <p className="page-note">{t('app.loading')}</p>}
        {events?.length === 0 && <p className="page-note">{t('service.eventsEmpty')}</p>}
        {events?.length > 0 && (
          <ul className="audit-log">
            {events.map((event) => (
              <li key={event.id}>
                <time dateTime={event.createdAt}>{time(event.createdAt)}</time>{' '}
                {describe(event)}
                {event.barName && <> · {event.barName}</>}
                {event.actorName && <> · {event.actorName}</>}
                {event.details?.ip && <> · {event.details.ip}</>}
              </li>
            ))}
          </ul>
        )}
        {nextBefore && (
          <div className="form-actions">
            <button type="button" className="btn btn-nav" onClick={loadMore}>{t('service.more')}</button>
          </div>
        )}
      </section>
    </>
  )
}

export default ServicePage
