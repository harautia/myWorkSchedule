import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import authService from '../../services/auth'
import { errorMessage } from '../../utils/forms'

// The platform admin's own email, on the Security page: the admin may have been
// created without one, and nobody else can set it. onChanged() reloads the user.
const AdminEmailSection = ({ email: current, onChanged }) => {
  const { t } = useTranslation()
  const [email, setEmail] = useState(current ?? '')
  const [password, setPassword] = useState('')
  const [notice, setNotice] = useState(null)
  const [error, setError] = useState(null)
  const [saving, setSaving] = useState(false)

  const handleSubmit = async (event) => {
    event.preventDefault()
    setSaving(true)
    setNotice(null)
    setError(null)
    try {
      const saved = await authService.updateEmail(email.trim(), password)
      setEmail(saved.email)
      setPassword('')
      setNotice(t('adminEmail.saved', { email: saved.email }))
      onChanged?.()
    } catch (err) {
      setError(errorMessage(err))
    }
    setSaving(false)
  }

  return (
    <section className="card security-card" aria-label={t('adminEmail.title')}>
      <h2>{t('adminEmail.title')}</h2>
      {!current && <p>{t('adminEmail.missing')}</p>}
      <p className="field-hint">{t('adminEmail.hint')}</p>
      <form onSubmit={handleSubmit}>
        <label className="form-field">
          {t('adminEmail.address')}
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" maxLength={254} required />
        </label>
        <label className="form-field">
          {t('adminEmail.password')}
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        {notice && <p className="form-notice" role="status">{notice}</p>}
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {saving ? t('common.saving') : t('common.save')}
        </button>
      </form>
    </section>
  )
}

export default AdminEmailSection
