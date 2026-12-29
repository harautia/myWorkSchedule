import { expect, test, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import AdminEmailSection from './AdminEmailSection'
import authService from '../../services/auth'

vi.mock('../../services/auth')

beforeEach(() => vi.resetAllMocks())

const fillAndSave = async (email) => {
  await userEvent.clear(screen.getByLabelText('Mail Address'))
  await userEvent.type(screen.getByLabelText('Mail Address'), email)
  await userEvent.type(screen.getByLabelText('Current password'), 'my-password')
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
}

test('an admin without an email adds one', async () => {
  authService.updateEmail.mockResolvedValue({ email: 'boss@example.com' })
  const onChanged = vi.fn()
  render(<AdminEmailSection email={null} onChanged={onChanged} />)
  expect(screen.getByText('Your account has no email yet.')).toBeInTheDocument()

  await fillAndSave('boss@example.com')
  expect(authService.updateEmail).toHaveBeenCalledWith('boss@example.com', 'my-password')
  expect(await screen.findByRole('status')).toHaveTextContent('boss@example.com')
  expect(screen.getByLabelText('Current password')).toHaveValue('')
  expect(onChanged).toHaveBeenCalled()
})

test('shows the current email, and the error when it cannot be changed', async () => {
  authService.updateEmail.mockRejectedValue({ response: { status: 403, data: { error: 'wrong password' } } })
  render(<AdminEmailSection email="old@example.com" />)
  expect(screen.getByLabelText('Mail Address')).toHaveValue('old@example.com')

  await fillAndSave('new@example.com')
  expect(await screen.findByRole('alert')).toHaveTextContent('wrong password')
  expect(screen.getByLabelText('Mail Address')).toHaveValue('new@example.com')
})
