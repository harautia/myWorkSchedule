import api from './api'
import { clearOfflineData } from './offline'

// user = { id, username, email, name, groups: [...], role, barId, barName,
//   organizationId, employeeId, emailVerified }

// login is an email address or a username. Answers { twoFactorRequired: true }
// and no user when the account uses two-factor login: send the code with
// loginWithCode next. A user who must still set it up also has
// twoFactorRequired, but is logged in.
const login = async (login, password) => {
  const res = await api.post('/login', { login, password })
  if (res.data.twoFactorRequired && !res.data.id) return res.data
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

// A platform admin sets or changes their own email.
const updateEmail = (email, password) => api.put('/me/email', { email, password }).then((res) => res.data)

export default { login, loginWithCode, logout, getCurrentUser, updateEmail }
