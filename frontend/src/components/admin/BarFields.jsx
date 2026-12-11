import { useTranslation } from 'react-i18next'
import TimezoneSelect from '../TimezoneSelect'
import TimeSelect from '../TimeSelect'
import { LANGUAGES } from '../../utils/forms'

// Controlled inputs for a bar's settings. value = { name, timezone, opensAt,
// closesAt, locale, accentColor }
const BarFields = ({ value, onChange }) => {
  const { t } = useTranslation()
  const set = (field) => (event) => onChange({ ...value, [field]: event.target.value })
  return (
    <div className="form-grid">
      <label className="form-field">
        {t('barSettings.name')}
        <input value={value.name} onChange={set('name')} maxLength={100} required />
      </label>
      <TimezoneSelect value={value.timezone} onChange={(timezone) => onChange({ ...value, timezone })} showTimeNow={false} />
      <label className="form-field">
        {t('barSettings.opens')}
        <TimeSelect value={value.opensAt} onChange={set('opensAt')} required />
      </label>
      <label className="form-field">
        {t('barSettings.closes')}
        <TimeSelect value={value.closesAt} onChange={set('closesAt')} required />
      </label>
      <label className="form-field">
        {t('barSettings.language')}
        <select value={value.locale} onChange={set('locale')}>
          {LANGUAGES.map(({ code, label }) => (
            <option key={code} value={code}>{label}</option>
          ))}
        </select>
      </label>
      <label className="form-field">
        {t('barSettings.accent')}
        <span className="input-with-button">
          <input type="color" value={value.accentColor} onChange={set('accentColor')} className="color-input" />
          <span className="accent-preview" style={{ '--accent': value.accentColor }}>{t('barSettings.accentPreview')}</span>
        </span>
      </label>
      <p className="field-hint form-grid-full">
        {t('barSettings.hint')}
      </p>
    </div>
  )
}

export default BarFields
