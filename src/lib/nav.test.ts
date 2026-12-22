import { describe, expect, it } from 'vitest'
import { footerItems, modulesFor } from './nav'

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

describe("the phone's bottom bar", () => {
  it('has DSR where Expenses was, for admin and CXO', () => {
    expect(footerItems('admin').map((i) => i.label)).toEqual(['DSR', 'Procurement', 'Clients', 'Finance', 'Team'])
    expect(footerItems('cxo')[0]).toEqual({ module: 'projects', label: 'DSR', tab: 'dpr' })
  })

  it('leaves a Supervisor their claims', () => {
    expect(footerItems('supervisor').map((i) => i.label)).toEqual(['Claims & Advances', 'Team', 'Daily report'])
  })
})

describe("the phone's Procurement button", () => {
  it('opens Vendors, where a vendor is paid', () => {
    expect(footerItems('admin').find((i) => i.module === 'procurement')).toEqual({ module: 'procurement', label: 'Procurement', tab: 'vendor' })
  })
})
