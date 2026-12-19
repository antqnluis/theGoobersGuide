import { Component, useEffect, useRef, type ReactNode } from 'react'
import { reloadPage } from '../lib/reloadPage'

type BoundaryState = { failed: boolean; error: unknown }

/**
 * The last line of defence: a render error anywhere in the app shows a way out instead of a blank
 * page. React itself reports the caught error to the console. Errors thrown in event handlers or
 * promises never reach a boundary; each feature shows those as its own error state.
 */
export class AppErrorBoundary extends Component<{ children: ReactNode }, BoundaryState> {
  // `failed` rather than checking `error`, since anything can be thrown, null included.
  state: BoundaryState = { failed: false, error: undefined }

  static getDerivedStateFromError(error: unknown): BoundaryState {
    return { failed: true, error }
  }

  render() {
    if (!this.state.failed) return this.props.children
    return <AppErrorScreen error={this.state.error} />
  }
}

function AppErrorScreen({ error }: { error: unknown }) {
  const headingRef = useRef<HTMLHeadingElement>(null)

  // The page under the reader's cursor just vanished: move focus to the explanation.
  useEffect(() => {
    headingRef.current?.focus()
  }, [])

  return (
    <main aria-labelledby="app-error-heading" className="not-found-page app-error">
      <div>
        <h1 id="app-error-heading" ref={headingRef} tabIndex={-1}>
          Something went wrong
        </h1>
        <p>
          This page hit an unexpected problem. Anything you already saved is safe, but unsaved
          changes on this screen may be lost. Reloading usually fixes it, including after the app
          has been updated.
        </p>
        <div className="app-error__actions">
          <button className="auth-button" onClick={reloadPage} type="button">
            Reload the page
          </button>
          {/* A full page load, so a broken screen cannot keep the router stuck. */}
          <a href="/app/campaigns">Back to your campaigns</a>
        </div>
        {import.meta.env.DEV && (
          <details className="app-error__details">
            <summary>Error details (development only)</summary>
            <pre>{error instanceof Error ? (error.stack ?? error.message) : String(error)}</pre>
          </details>
        )}
      </div>
    </main>
  )
}
