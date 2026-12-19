import { act, renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { useDestinationState } from './useDestinationState'

type Screen = { type: 'list' } | { type: 'note'; id: string }

describe('useDestinationState', () => {
  it('reports the first visit as new and later visits as repeats', () => {
    const { result } = renderHook(() => useDestinationState<Screen>({ type: 'list' }))
    expect(result.current.opened).toBe(false)

    let repeat = true
    act(() => {
      repeat = result.current.visit()
    })
    expect(repeat).toBe(false)
    expect(result.current.opened).toBe(true)

    act(() => {
      repeat = result.current.visit()
    })
    expect(repeat).toBe(true)
  })

  it('resets the screen and unsaved flag but keeps the filter and opened state', () => {
    const { result } = renderHook(() => useDestinationState<Screen>({ type: 'list' }))
    act(() => {
      result.current.visit()
      result.current.setScreen({ type: 'note', id: 'n1' })
      result.current.setDirty(true)
      result.current.setFilter('owlbear')
    })
    expect(result.current.screen).toEqual({ type: 'note', id: 'n1' })

    act(() => result.current.reset())

    expect(result.current.screen).toEqual({ type: 'list' })
    expect(result.current.dirty).toBe(false)
    expect(result.current.filter).toBe('owlbear')
    expect(result.current.opened).toBe(true)
  })
})
