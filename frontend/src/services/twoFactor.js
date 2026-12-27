import api from './api'

// { enabled, required, recoveryCodesLeft }
const getStatus = () => api.get('/2fa').then((res) => res.data)

// Starts the setup: { secret, otpauthUrl } to enter in the authenticator app.
const setup = () => api.post('/2fa/setup').then((res) => res.data)

// Confirms the setup with a code from the app; returns the recovery codes
// (shown once).
const enable = (code) => api.post('/2fa/enable', { code }).then((res) => res.data.recoveryCodes)

const disable = (password, code) => api.post('/2fa/disable', { password, code })

export default { getStatus, setup, enable, disable }
