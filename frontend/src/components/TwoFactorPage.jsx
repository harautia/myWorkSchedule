import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import twoFactorService from '../services/twoFactor'
import { errorMessage } from '../utils/forms'

// Splits the secret into groups of four so it is easier to type.
const grouped = (secret) => secret.match(/.{1,4}/g).join(' ')

// Two-factor login with an authenticator app: status, setup and turning off.
// `forced` is the page an admin sees until it is set up (nothing else works
// before); onChanged() tells the app to reload the user afterwards.
const TwoFactorPage = ({ forced = false, onChanged }) => {
  const { t } = useTranslation()
  const [status, setStatus] = useState(null)
  const [setup, setSetup] = useState(null)
  const [recoveryCodes, setRecoveryCodes] = useState(null)
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    twoFactorService.getStatus().then(setStatus).catch((err) => setError(errorMessage(err)))
  }, [])

  const run = async (action) => {
    setBusy(true)
    setError(null)
    try {
      await action()
    } catch (err) {
      setError(errorMessage(err))
    }
    setBusy(false)
  }

  const handleStart = () => run(async () => setSetup(await twoFactorService.setup()))

  const handleEnable = (event) => {
    event.preventDefault()
    return run(async () => {
      setRecoveryCodes(await twoFactorService.enable(code.trim()))
      setSetup(null)
      setCode('')
    })
  }

  const handleDisable = (event) => {
    event.preventDefault()
    return run(async () => {
      await twoFactorService.disable(password, code.trim())
      setPassword('')
      setCode('')
      setStatus(await twoFactorService.getStatus())
      onChanged?.()
    })
  }

  const handleDone = async () => {
    setRecoveryCodes(null)
    setStatus(await twoFactorService.getStatus())
    onChanged?.()
  }

  if (!status) {
    return <section className="billing-page">{error ? <p className="form-error" role="alert">{error}</p> : t('app.loading')}</section>
  }

  return (
    <section className="billing-page" aria-label={t('twoFactor.title')}>
      <h2>{t('twoFactor.title')}</h2>
      {forced && <p className="form-notice" role="status">{t('twoFactor.required')}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}

      {recoveryCodes && (
        <div>
          <h3>{t('twoFactor.recoveryTitle')}</h3>
          <p className="field-hint">{t('twoFactor.recoveryHint')}</p>
          <ul className="recovery-codes">
            {recoveryCodes.map((value) => <li key={value}><code>{value}</code></li>)}
          </ul>
          <button type="button" className="btn btn-primary" onClick={handleDone}>{t('twoFactor.saved')}</button>
        </div>
      )}

      {!recoveryCodes && status.enabled && (
        <form onSubmit={handleDisable}>
          <p>{t('twoFactor.on', { count: status.recoveryCodesLeft })}</p>
          {status.required ? (
            <p className="field-hint">{t('twoFactor.cantDisable')}</p>
          ) : (
            <>
              <p className="field-hint">{t('twoFactor.disableHint')}</p>
              <label className="form-field">
                {t('login.password')}
                <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
              </label>
              <label className="form-field">
                {t('twoFactor.code')}
                <input value={code} onChange={(e) => setCode(e.target.value)} autoComplete="one-time-code" required />
              </label>
              <button type="submit" className="btn" disabled={busy}>{t('twoFactor.disable')}</button>
            </>
          )}
        </form>
      )}

      {!recoveryCodes && !status.enabled && !setup && (
        <div>
          <p>{t('twoFactor.off')}</p>
          <p className="field-hint">{t('twoFactor.intro')}</p>
          <button type="button" className="btn btn-primary" onClick={handleStart} disabled={busy}>{t('twoFactor.start')}</button>
        </div>
      )}

      {!recoveryCodes && !status.enabled && setup && (
        <form onSubmit={handleEnable}>
          <ol className="setup-steps">
            <li>
              {t('twoFactor.step1')}
              <p><code className="totp-secret">{grouped(setup.secret)}</code></p>
              <p className="field-hint"><a href={setup.otpauthUrl}>{t('twoFactor.openApp')}</a></p>
            </li>
            <li>{t('twoFactor.step2')}</li>
          </ol>
          <label className="form-field">
            {t('twoFactor.code')}
            <input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" maxLength={6} required />
          </label>
          <button type="submit" className="btn btn-primary" disabled={busy}>{t('twoFactor.confirm')}</button>
        </form>
      )}
    </section>
  )
}

export default TwoFactorPage
