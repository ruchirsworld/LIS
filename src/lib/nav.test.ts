import { describe, expect, it } from 'vitest'
import { modulesFor } from './nav'

describe('daily reports in the menu', () => {
  const projectTabs = (role: 'admin' | 'cxo' | 'supervisor') => modulesFor(role).find((m) => m.id === 'projects')?.tabs

  it('sits beside Projects for admin and CXO', () => {
    expect(projectTabs('admin')).toEqual(['projects', 'dpr'])
    expect(projectTabs('cxo')).toEqual(['projects', 'dpr'])
  })

  it('is all a Supervisor sees there: not the Projects page', () => {
    expect(projectTabs('supervisor')).toEqual(['dpr'])
  })
})
