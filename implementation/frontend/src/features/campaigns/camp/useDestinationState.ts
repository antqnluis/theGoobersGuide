import { useState } from 'react'

/**
 * What one camp destination remembers while the camp is open: the screen it shows, whether that
 * screen holds unsaved edits, its list filter, and whether it has been opened yet (its data loads
 * on the first visit and refreshes on each one after).
 */
export function useDestinationState<S>(initial: S) {
  const [screen, setScreen] = useState<S>(initial)
  const [dirty, setDirty] = useState(false)
  const [filter, setFilter] = useState('')
  const [opened, setOpened] = useState(false)

  return {
    screen,
    setScreen,
    dirty,
    setDirty,
    filter,
    setFilter,
    opened,
    /** Marks the destination opened; true when it already was, so the caller refreshes it. */
    visit() {
      if (opened) return true
      setOpened(true)
      return false
    },
    /** Back to the first screen with nothing unsaved, as when the destination closes. */
    reset() {
      setScreen(initial)
      setDirty(false)
    },
  }
}
