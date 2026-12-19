import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Suspense, lazy, useState, type ComponentType } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { reloadPage } from '../lib/reloadPage'
import { AppErrorBoundary } from './AppErrorBoundary'

vi.mock('../lib/reloadPage', () => ({ reloadPage: vi.fn() }))

let consoleError: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  vi.mocked(reloadPage).mockReset()
  // React reports every caught render error to the console; keep the test output readable.
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

afterEach(() => {
  cleanup()
  consoleError.mockRestore()
  vi.unstubAllEnvs()
})

/** A sheet whose data arrived in a shape the code did not expect. */
function BrokenSheet({ sheet }: { sheet: { abilities?: { str: number } } }) {
  return <p>Strength {sheet.abilities!.str}</p>
}

/** A screen that works until the player opens the part with the bug. */
function SheetWithBrokenTab() {
  const [open, setOpen] = useState(false)
  return (
    <section>
      <h1>Character sheet</h1>
      <button onClick={() => setOpen(true)} type="button">
        Open abilities
      </button>
      {open && <BrokenSheet sheet={{}} />}
    </section>
  )
}

describe('AppErrorBoundary', () => {
  it('leaves a working page alone', () => {
    render(
      <AppErrorBoundary>
        <h1>Your campaigns</h1>
      </AppErrorBoundary>,
    )

    expect(screen.getByRole('heading', { name: 'Your campaigns' })).toBeVisible()
    expect(screen.queryByRole('heading', { name: 'Something went wrong' })).not.toBeInTheDocument()
    expect(consoleError).not.toHaveBeenCalled()
  })

  it('replaces a page that crashes after an interaction, focuses the explanation, and reports the error', async () => {
    const user = userEvent.setup()
    render(
      <AppErrorBoundary>
        <SheetWithBrokenTab />
      </AppErrorBoundary>,
    )
    expect(screen.getByRole('heading', { name: 'Character sheet' })).toBeVisible()

    await user.click(screen.getByRole('button', { name: 'Open abilities' }))

    const heading = screen.getByRole('heading', { name: 'Something went wrong' })
    expect(heading).toHaveFocus()
    expect(screen.getByRole('main', { name: 'Something went wrong' })).toBeVisible()
    // The broken page is gone rather than half-rendered.
    expect(screen.queryByRole('heading', { name: 'Character sheet' })).not.toBeInTheDocument()
    // The error is not swallowed: it still reaches the console (and any future reporter).
    expect(
      consoleError.mock.calls.some((args: unknown[]) =>
        args.some((arg) => arg instanceof TypeError),
      ),
    ).toBe(true)
  })

  it('catches a code chunk that no longer exists after a deploy', async () => {
    const MissingChunk = lazy<ComponentType>(() =>
      Promise.reject(
        new TypeError('Failed to fetch dynamically imported module: /assets/GalaxyCanvas-old.js'),
      ),
    )
    render(
      <AppErrorBoundary>
        <Suspense fallback={<p>Loading the galaxy…</p>}>
          <MissingChunk />
        </Suspense>
      </AppErrorBoundary>,
    )

    expect(await screen.findByRole('heading', { name: 'Something went wrong' })).toBeVisible()
    expect(screen.queryByText('Loading the galaxy…')).not.toBeInTheDocument()
  })

  it('still shows the way out when something other than an Error is thrown', () => {
    function ThrowsString(): never {
      throw 'campaign_unavailable'
    }
    render(
      <AppErrorBoundary>
        <ThrowsString />
      </AppErrorBoundary>,
    )

    expect(screen.getByRole('heading', { name: 'Something went wrong' })).toBeVisible()
  })

  it('reloads the page, or leaves with a full page load to the campaigns', async () => {
    const user = userEvent.setup()
    render(
      <AppErrorBoundary>
        <BrokenSheet sheet={{}} />
      </AppErrorBoundary>,
    )

    await user.click(screen.getByRole('button', { name: 'Reload the page' }))
    expect(reloadPage).toHaveBeenCalledTimes(1)

    const back = screen.getByRole('link', { name: 'Back to your campaigns' })
    expect(back).toHaveAttribute('href', '/app/campaigns')
  })

  it('shows the error itself only in development', () => {
    const { unmount } = render(
      <AppErrorBoundary>
        <BrokenSheet sheet={{}} />
      </AppErrorBoundary>,
    )
    expect(screen.getByText('Error details (development only)')).toBeInTheDocument()
    expect(screen.getByText(/reading 'str'/)).toBeInTheDocument()
    unmount()

    vi.stubEnv('DEV', false)
    render(
      <AppErrorBoundary>
        <BrokenSheet sheet={{}} />
      </AppErrorBoundary>,
    )
    expect(screen.getByRole('heading', { name: 'Something went wrong' })).toBeVisible()
    expect(screen.queryByText('Error details (development only)')).not.toBeInTheDocument()
    expect(screen.queryByText(/reading 'str'/)).not.toBeInTheDocument()
  })
})
