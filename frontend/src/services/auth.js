import api from './api'
import { clearOfflineData } from './offline'

// user = { id, username, email, name, groups: [...], role, barId, barName,
//   organizationId, employeeId, emailVerified }

// login is an email address or a username. Answers { twoFactorRequired: true }
// when the account uses two-factor login: send the code with loginWithCode next.
const login = async (login, password) => {
  const res = await api.post('/login', { login, password })
  if (res.data.twoFactorRequired) return res.data
  await clearOfflineData()
  return res.data
}

// The second step: a code from the authenticator app, or a recovery code.
const loginWithCode = async (code) => {
  const res = await api.post('/login/2fa', { code })
  await clearOfflineData()
  return res.data
}

const logout = async () => {
  await clearOfflineData()
  return api.post('/logout')
}

// The logged-in user, or null when there is no valid session.
const getCurrentUser = () =>
  api
    .get('/me')
    .then((res) => res.data)
    .catch((error) => {
      if (error.response?.status === 401) return null
      throw error
    })

export default { login, loginWithCode, logout, getCurrentUser }
