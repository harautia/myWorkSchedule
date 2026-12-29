import { describe, expect, test, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import TwoFactorPage from './TwoFactorPage'
import LoginPage from './LoginPage'
import twoFactorService from '../services/twoFactor'
import authService from '../services/auth'

vi.mock('../services/twoFactor')
vi.mock('../services/auth')
vi.mock('../services/accountLinks')

beforeEach(() => vi.resetAllMocks())

describe('TwoFactorPage', () => {
  test('sets up two-factor login and shows the recovery codes once', async () => {
    twoFactorService.getStatus.mockResolvedValue({ enabled: false, required: false, recoveryCodesLeft: 0 })
    twoFactorService.setup.mockResolvedValue({ secret: 'ABCDEFGHIJKLMNOP', otpauthUrl: 'otpauth://totp/x' })
    twoFactorService.enable.mockResolvedValue(['aaaaa-bbbbb', 'ccccc-ddddd'])
    const onChanged = vi.fn()
    const user = userEvent.setup()
    render(<TwoFactorPage onChanged={onChanged} />)

    await user.click(await screen.findByRole('button', { name: 'Set up' }))
    expect(await screen.findByText('ABCD EFGH IJKL MNOP')).toBeInTheDocument()
    expect(await screen.findByAltText('QR code for the authenticator app')).toHaveAttribute('src', expect.stringMatching(/^data:image\/svg\+xml/))
    await user.type(screen.getByLabelText('Code'), '123456')
    await user.click(screen.getByRole('button', { name: 'Turn on' }))

    expect(twoFactorService.enable).toHaveBeenCalledWith('123456')
    expect(await screen.findByText('aaaaa-bbbbb')).toBeInTheDocument()

    twoFactorService.getStatus.mockResolvedValue({ enabled: true, required: false, recoveryCodesLeft: 2 })
    await user.click(screen.getByRole('button', { name: 'I have saved them' }))
    expect(onChanged).toHaveBeenCalled()
  })

  test('an admin is told it is required and cannot turn it off', async () => {
    twoFactorService.getStatus.mockResolvedValue({ enabled: true, required: true, recoveryCodesLeft: 5 })
    render(<TwoFactorPage forced />)
    expect(await screen.findByText(/can't turn it off/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Turn off' })).not.toBeInTheDocument()
  })
})

describe('LoginPage with two-factor login', () => {
  test('an admin who has not set it up yet is logged in, not asked for a code', async () => {
    const admin = { id: 1, name: 'Admin', twoFactorRequired: true, twoFactorEnabled: false }
    authService.login.mockResolvedValue(admin)
    const onLogin = vi.fn()
    const user = userEvent.setup()
    render(<LoginPage onLogin={onLogin} emailEnabled={false} />)

    await user.type(screen.getByLabelText('Email or username'), 'admin')
    await user.type(screen.getByLabelText('Password'), 'secret')
    await user.click(screen.getByRole('button', { name: 'Log in' }))
    expect(onLogin).toHaveBeenCalledWith(admin)
    expect(screen.queryByLabelText('Code')).not.toBeInTheDocument()
  })

  test('asks for the code after the password', async () => {
    authService.login.mockResolvedValue({ twoFactorRequired: true })
    authService.loginWithCode.mockResolvedValue({ id: 1, name: 'Admin' })
    const onLogin = vi.fn()
    const user = userEvent.setup()
    render(<LoginPage onLogin={onLogin} emailEnabled={false} />)

    await user.type(screen.getByLabelText('Email or username'), 'admin')
    await user.type(screen.getByLabelText('Password'), 'a-long-password')
    await user.click(screen.getByRole('button', { name: 'Log in' }))
    expect(onLogin).not.toHaveBeenCalled()

    await user.type(await screen.findByLabelText('Code'), '654321')
    await user.click(screen.getByRole('button', { name: 'Log in' }))
    expect(authService.loginWithCode).toHaveBeenCalledWith('654321')
    expect(onLogin).toHaveBeenCalledWith({ id: 1, name: 'Admin' })
  })
})
