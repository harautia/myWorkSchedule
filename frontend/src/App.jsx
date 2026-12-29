import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import AcceptInvitePage from './components/AcceptInvitePage'
import AdminEmailSection from './components/admin/AdminEmailSection'
import AppFooter from './components/AppFooter'
import BarSettingsPage from './components/BarSettingsPage'
import BarsPage from './components/BarsPage'
import ServicePage from './components/ServicePage'
import BillingPage from './components/BillingPage'
import { DeletionBanner, SubscriptionBanner, SubscriptionInactive, SupportBanner } from './components/StatusBanners'
import EmployeesPage from './components/EmployeesPage'
import GroupBadges from './components/GroupBadges'
import LoginPage from './components/LoginPage'
import OnboardingChecklist from './components/OnboardingChecklist'
import ResetPasswordPage from './components/ResetPasswordPage'
import SchedulePage from './components/SchedulePage'
import TwoFactorPage from './components/TwoFactorPage'
import SignupPage from './components/SignupPage'
import VerifyEmailBanner from './components/VerifyEmailBanner'
import VerifyEmailPage from './components/VerifyEmailPage'
import adminService from './services/admin'
import appInfoService from './services/appInfo'
import authService from './services/auth'
import barService from './services/bar'
import { setUnauthorizedHandler } from './services/api'
import useOnline from './hooks/useOnline'
import { ADMIN, canEditSchedule, pagesFor, subscriptionAccess } from './utils/access'
import { applyBarSettings } from './utils/barSettings'
import { clearLinkFromUrl, linkFromUrl } from './utils/links'

// How often, and how many times, the app checks whether Stripe has confirmed
// a new subscription.
const BILLING_CHECK_MS = 2000
const BILLING_CHECKS = 15

const App = () => {
  const { t } = useTranslation()
  // undefined = still checking the session, null = logged out
  const [user, setUser] = useState(undefined)
  const [page, setPage] = useState(null)
  const [appInfo, setAppInfo] = useState(null)
  // An invitation or password reset link the app was opened with.
  const [link, setLink] = useState(linkFromUrl)
  // The user's bar with its settings, and which bar it was loaded for: the
  // pages wait until it matches the logged-in user's bar.
  const [loadedBar, setLoadedBar] = useState({ forBarId: null, bar: null })
  // Only the bar loaded for the current user counts (none after logging out).
  const bar = loadedBar.forBarId === user?.barId ? loadedBar.bar : null
  const online = useOnline()

  useEffect(() => {
    setUnauthorizedHandler(() => setUser(null))
    authService
      .getCurrentUser()
      .then(setUser)
      .catch(() => setUser(null))
    // The footer works without it, e.g. offline.
    appInfoService.getAppInfo().then(setAppInfo).catch(() => {})
  }, [])

  // Every page shows dates and times the bar's way, so load its settings first.
  const barId = user?.barId
  useEffect(() => {
    if (!barId) {
      document.documentElement.style.removeProperty('--accent')
      return
    }
    barService
      .getBar()
      .then((data) => {
        applyBarSettings(data)
        setLoadedBar({ forBarId: barId, bar: data })
      })
      // Without the settings (e.g. offline with nothing cached) the defaults are used.
      .catch(() => setLoadedBar({ forBarId: barId, bar: null }))
  }, [barId])

  const handleBarSaved = (saved) => {
    applyBarSettings(saved)
    setLoadedBar({ forBarId: saved.id, bar: saved })
  }

  const closeLink = () => {
    clearLinkFromUrl()
    setLink(null)
  }

  // Logged in by accepting an invitation or by signing up.
  const handleNewAccount = (newUser) => {
    closeLink()
    setUser(newUser)
  }

  // After confirming the email: the logged-in user (if any) is now verified.
  const handleVerified = () => {
    closeLink()
    authService.getCurrentUser().then(setUser).catch(() => {})
  }

  const handleLogout = async () => {
    await authService.logout()
    setUser(null)
    setPage(null)
  }

  const refreshUser = () => authService.getCurrentUser().then(setUser).catch(() => {})

  // Support mode: the admin now sees the bar; leaving returns to the bars.
  const handleSupport = async () => {
    await refreshUser()
    setPage('schedule')
  }
  const handleLeaveSupport = async () => {
    await adminService.leaveSupport().catch(() => {})
    await refreshUser()
    setPage('bars')
  }

  // Back from Stripe Checkout (/?billing=success): the subscription is set up
  // by Stripe's webhook, which may take a moment, so check again a few times.
  const billingResult = link?.type === 'billing' ? link.result : null
  const billingChecks = useRef(0)
  const waitingForStripe = billingResult === 'success' && user?.subscriptionStatus === 'incomplete'
  useEffect(() => {
    if (billingResult) clearLinkFromUrl()
  }, [billingResult])
  useEffect(() => {
    if (!waitingForStripe || billingChecks.current >= BILLING_CHECKS) return
    const timer = setTimeout(() => {
      billingChecks.current += 1
      authService.getCurrentUser().then(setUser).catch(() => {})
    }, BILLING_CHECK_MS)
    return () => clearTimeout(timer)
  }, [waitingForStripe, user])

  // A link from an email comes first, even if someone is logged in.
  if (link?.type === 'invite') {
    return (
      <>
        <AcceptInvitePage token={link.token} onLogin={handleNewAccount} onCancel={closeLink} />
        <AppFooter info={appInfo} />
      </>
    )
  }
  if (link?.type === 'reset') {
    return (
      <>
        <ResetPasswordPage token={link.token} onDone={closeLink} />
        <AppFooter info={appInfo} />
      </>
    )
  }

  if (link?.type === 'verify') {
    return (
      <>
        <VerifyEmailPage token={link.token} onDone={handleVerified} />
        <AppFooter info={appInfo} />
      </>
    )
  }

  if (user === undefined) return <div className="app-loading">{t('app.checkingSession')}</div>
  if (user === null) {
    const signupEnabled = Boolean(appInfo?.signupEnabled)
    return (
      <>
        {link?.type === 'signup' && signupEnabled ? (
          <SignupPage turnstileSiteKey={appInfo.turnstileSiteKey} onSignup={handleNewAccount} onCancel={closeLink} />
        ) : (
          <LoginPage
            onLogin={setUser}
            emailEnabled={Boolean(appInfo?.emailEnabled)}
            onSignup={signupEnabled ? () => setLink({ type: 'signup' }) : undefined}
          />
        )}
        <AppFooter info={appInfo} />
      </>
    )
  }

  // An admin must set up two-factor login before anything else works.
  if (user.twoFactorRequired && !user.twoFactorEnabled) {
    return (
      <div>
        <header className="app-header">
          <img src="/App-logo.png" alt="" width="32" height="32" />
          <h1>{t('app.titleNoBar')}</h1>
          <div className="user-menu">
            <span className="user-name">{user.name}</span>
            <button type="button" className="btn btn-nav" onClick={handleLogout}>{t('app.logout')}</button>
          </div>
        </header>
        <TwoFactorPage forced onChanged={refreshUser} />
        <AppFooter info={appInfo} />
      </div>
    )
  }

  if (user.barId && loadedBar.forBarId !== user.barId) return <div className="app-loading">{t('app.loading')}</div>

  const pages = pagesFor(user)
  const activePage = pages.includes(page) ? page : pages[0]
  // The bar's current name, so a renamed bar shows at once.
  const barName = bar?.name ?? user.barName
  const title = barName ? t('app.title', { bar: barName }) : t('app.titleNoBar')

  return (
    <div>
      <header className="app-header">
        <img src="/App-logo.png" alt="" width="32" height="32" />
        <h1>{title}</h1>
        <div className="user-menu">
          <span className="user-name">{user.name}</span>
          <GroupBadges groups={user.groups} role={user.role} />
          <button type="button" className="btn btn-nav" onClick={handleLogout}>
            {t('app.logout')}
          </button>
        </div>
      </header>

      {!online && (
        <p className="offline-banner" role="status">
          {t('app.offline')}
        </p>
      )}
      {user.supportMode && <SupportBanner barName={barName} onLeave={handleLeaveSupport} />}
      {user.emailVerified === false && <VerifyEmailBanner email={user.email} />}
      <SubscriptionBanner user={user} onBilling={() => setPage('billing')} />
      {bar?.scheduledDeletionAt && (
        <DeletionBanner date={bar.scheduledDeletionAt} onSettings={user.role === 'owner' && !user.supportMode ? () => setPage('settings') : null} />
      )}
      {billingResult && (
        <div className="notice-banner" role="status">
          <span>
            {billingResult === 'cancelled'
              ? t('billing.returnCancelled')
              : waitingForStripe ? t('billing.returnWaiting') : t('billing.returnSuccess')}
          </span>
          <button type="button" className="link-button" onClick={closeLink}>{t('onboarding.close')}</button>
        </div>
      )}

      {pages.length > 1 && (
        <nav aria-label={t('app.pagesLabel')}>
          {pages.map((key) => (
            <button
              key={key}
              type="button"
              className={`btn btn-nav${activePage === key ? ' is-active' : ''}`}
              aria-current={activePage === key ? 'page' : undefined}
              onClick={() => setPage(key)}
            >
              {t(`app.pages.${key}`)}
            </button>
          ))}
        </nav>
      )}

      {/* Read again when the page changes, so a step just done is ticked. */}
      {canEditSchedule(user) && online && <OnboardingChecklist key={activePage} onGo={setPage} />}
      {activePage === 'schedule' && <SchedulePage canEdit={canEditSchedule(user)} employeeId={user.employeeId} />}
      {activePage === 'employees' && <EmployeesPage />}
      {activePage === 'settings' && bar && (
        <BarSettingsPage bar={bar} onSaved={handleBarSaved} isOwner={user.role === 'owner' && !user.supportMode} />
      )}
      {activePage === 'billing' && <BillingPage key={user.subscriptionStatus} />}
      {activePage === 'bars' && <BarsPage hosted={appInfo?.deploymentMode === 'hosted'} onSupport={handleSupport} />}
      {activePage === 'service' && <ServicePage />}
      {activePage === 'security' && user.groups.includes(ADMIN) && <AdminEmailSection email={user.email} onChanged={refreshUser} />}
      {activePage === 'security' && <TwoFactorPage onChanged={refreshUser} />}
      {!activePage && (user.barId && subscriptionAccess(user) === 'billing_only'
        ? <SubscriptionInactive />
        : <p className="page-note">{t('app.noPages')}</p>)}

      <AppFooter info={appInfo} />
    </div>
  )
}

export default App
