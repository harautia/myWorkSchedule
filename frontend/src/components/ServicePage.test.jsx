import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import ServicePage from './ServicePage'
import adminService from '../services/admin'

vi.mock('../services/admin')

const STATUS = {
  version: '0.3.0',
  deploymentMode: 'self-hosted',
  node: 'v22.16.0',
  startedAt: '2026-12-25T08:00:00Z',
  uptimeSeconds: 3 * 3600 + 120,
  database: { ok: true, latencyMs: 4 },
  email: { configured: false },
  stripe: { enabled: false, lastWebhookAt: null },
  jobs: {
    billing: { lastRunAt: '2026-12-25T10:00:00Z', durationMs: 12, ok: true, result: {}, error: null },
    deletion: { lastRunAt: '2026-12-25T10:00:00Z', durationMs: 3, ok: false, result: null, error: 'boom' }
  },
  errorsLast24h: 2,
  failedLoginsLast24h: 7
}

const EVENT = { id: 5, action: 'auth.login_failed', actorName: 'Anna', barId: 1, barName: 'Imaginary Bar', details: { ip: '10.0.0.1' }, createdAt: '2026-12-25T09:00:00Z' }

beforeEach(() => {
  vi.resetAllMocks()
  adminService.getStatus.mockResolvedValue(STATUS)
  adminService.getEvents.mockResolvedValue({ events: [EVENT], nextBefore: null })
})

describe('ServicePage', () => {
  test('shows the status, the jobs and the events', async () => {
    render(<ServicePage />)

    expect(await screen.findByText(/Connected \(4 ms\)/)).toBeInTheDocument()
    expect(screen.getByText(/Not configured/)).toBeInTheDocument()
    expect(screen.getByText('7')).toBeInTheDocument()
    expect(screen.getByText(/Failed: boom/)).toBeInTheDocument()
    expect(await screen.findByText(/Failed login(?!s)/)).toBeInTheDocument()
    expect(screen.getByText(/10\.0\.0\.1/)).toBeInTheDocument()
  })

  test('reloads the events with the chosen filter', async () => {
    render(<ServicePage />)
    await screen.findByText(/Failed login(?!s)/)

    await userEvent.selectOptions(screen.getByLabelText('Show'), 'Errors')

    expect(adminService.getEvents).toHaveBeenLastCalledWith({ action: 'error.' })
  })

  test('loads older events on request', async () => {
    adminService.getEvents
      .mockResolvedValueOnce({ events: [EVENT], nextBefore: 5 })
      .mockResolvedValueOnce({ events: [{ ...EVENT, id: 4, action: 'job.failed', details: { job: 'billing', message: 'x' } }], nextBefore: null })
    render(<ServicePage />)

    await userEvent.click(await screen.findByRole('button', { name: 'Show older' }))

    expect(adminService.getEvents).toHaveBeenLastCalledWith({ action: '', before: 5 })
    expect(await screen.findByText(/Background job billing failed/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Show older' })).not.toBeInTheDocument()
  })

  test('says so when the status cannot be loaded', async () => {
    adminService.getStatus.mockRejectedValue(new Error('network'))
    render(<ServicePage />)

    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load the service status.")
  })
})
