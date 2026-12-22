import { describe, expect, it } from 'vitest'
import { isFinished, PROJECT_STATUSES, projectStatusPatch } from './projects'

describe('project statuses', () => {
  it('are listed Active, Inactive, Completed, Closed', () => {
    expect(PROJECT_STATUSES.map((s) => s.label)).toEqual(['Active', 'Inactive', 'Completed', 'Closed'])
  })

  it('counts Completed and Closed as finished', () => {
    expect(PROJECT_STATUSES.filter((s) => isFinished(s.value)).map((s) => s.value)).toEqual(['completed', 'closed'])
  })
})

describe('projectStatusPatch', () => {
  it('records the day the work finished', () => {
    expect(projectStatusPatch('completed', '2026-12-22')).toEqual({ status: 'completed', end_date: '2026-12-22' })
    expect(projectStatusPatch('closed', '2026-12-22', { status: 'active', end_date: null })).toEqual({ status: 'closed', end_date: '2026-12-22' })
  })

  it('keeps that day when a Completed project is Closed', () => {
    expect(projectStatusPatch('closed', '2026-12-22', { status: 'completed', end_date: '2026-11-30' })).toEqual({ status: 'closed', end_date: '2026-11-30' })
  })

  it('clears it on going back to Active or Inactive', () => {
    expect(projectStatusPatch('active', '2026-12-22', { status: 'closed', end_date: '2026-11-30' })).toEqual({ status: 'active', end_date: null })
    expect(projectStatusPatch('inactive', '2026-12-22')).toEqual({ status: 'inactive', end_date: null })
  })
})
