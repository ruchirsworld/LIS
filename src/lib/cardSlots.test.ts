import { describe, expect, it } from 'vitest'
import { pickSlots, type CardSlot } from './cardSlots'

/** The headings of each record list (arrow and menu columns are blank), and what its phone card should show. */
const lists: [string, string, Partial<Record<CardSlot, string>>][] = [
  ['vendor bills', '|Ref ID|Vendor|Description|Date|Total|Paid|Due|', { title: 'Vendor', amount: 'Total', date: 'Date', detail: 'Description' }],
  ['invoice ledger', '|ID|Invoice no.|Client|Invoice date|Due date|Net payable|Paid|Due|Status|', { title: 'Client', amount: 'Net payable', date: 'Invoice date', detail: 'Invoice no.' }],
  ['client receipts', '|ID|Date|Client|Against invoice|Amount|Reference|Payment mode|', { title: 'Client', amount: 'Amount', date: 'Date', detail: 'Against invoice' }],
  ['vendor payments', '|ID|Date|Vendor|Against bill|Amount|Reference|Payment mode|', { title: 'Vendor', amount: 'Amount', date: 'Date', detail: 'Against bill' }],
  ['vendor advances', '|ID|Date|Vendor|Paid|Set against bills|Not yet used|Reference|', { title: 'Vendor', amount: 'Paid', date: 'Date', detail: 'Reference' }],
  ['expenses', '||ID|Date|Amount|Description|Cost center|', { title: 'Description', amount: 'Amount', date: 'Date', detail: 'Cost center' }],
  ['reimbursements', '|ID|Date|User|Against expense|Amount|Reference|Payment mode|Status|', { title: 'User', amount: 'Amount', date: 'Date', detail: 'Against expense' }],
  ['loans', '|ID|Type|Lender|Date taken|Principal|ROI|Principal repaid|Interest paid|Outstanding|', { title: 'Lender', amount: 'Principal', date: 'Date taken', detail: 'Type' }],
  ['capital', '|ID|Partner|Type|Date|Amount|Notes|', { title: 'Partner', amount: 'Amount', date: 'Date', detail: 'Type' }],
  ['transfers', '|ID|From|To|Date|Amount|Notes|', { title: 'From', amount: 'Amount', date: 'Date', detail: 'To' }],
  ['other receipts', '|ID|Date|What|From|Into|Amount|', { title: 'What', amount: 'Amount', date: 'Date', detail: 'From' }],
  ['wage runs', '|ID|Staff|Period|Amount|', { title: 'Staff', amount: 'Amount', date: 'Period', detail: 'ID' }],
  ['wage payments', '|ID|Staff|Date|Account|Amount|Advance recovered|', { title: 'Staff', amount: 'Amount', date: 'Date', detail: 'Account' }],
  ['imprest requests', 'Supervisor|Date|Worker|Amount|', { title: 'Worker', amount: 'Amount', date: 'Date', detail: 'Supervisor' }],
  ['imprest history', '|Date|Type|Amount|Account|', { title: 'Type', amount: 'Amount', date: 'Date', detail: 'Account' }],
  ['project expenses', '|Date|ID|Description|Sub-head|Type|Amount|', { title: 'Description', amount: 'Amount', date: 'Date', detail: 'Sub-head' }],
  ['project purchases', '|Date|ID|Vendor|Sub-head|Total|Paid|Due|', { title: 'Vendor', amount: 'Total', date: 'Date', detail: 'Sub-head' }],
  ['project invoices', '|Date|ID|Amount|GST|TDS|Net (ex GST)|Received|Due|Status|', { title: 'ID', amount: 'Net (ex GST)', date: 'Date', detail: 'Status' }],
  ['project receipts', '|Date|ID|Invoice|Account|Amount|', { title: 'Invoice', amount: 'Amount', date: 'Date', detail: 'Account' }],
  ['project trips', '|ID|Trip|Traveler|Dates|Status|Spent|', { title: 'Trip', amount: 'Spent', date: 'Dates', detail: 'Traveler' }],
  ['admin bank accounts', '|Name|Account number|Opening balance|', { title: 'Name', amount: 'Opening balance', detail: 'Account number' }],
  ['admin clients', '|ID|Client|Client code|Address|City|State|Pin code|GST|Email|', { title: 'Client', detail: 'City' }],
  ['admin projects', '|Code|Project|Client|Project location|Budget|Total value|Start date|End date|Status|', { title: 'Project', amount: 'Total value', date: 'Start date', detail: 'Client' }],
  ['admin staff', '|ID|Name|Phone|Daily rate|Supervisor|Default project|Start|End|', { title: 'Name', amount: 'Daily rate', date: 'Start', detail: 'Supervisor' }],
  ['admin users', '|Name|Phone|Role|', { title: 'Name', detail: 'Role' }],
  ['admin vendors', '|ID|Vendor|Category|Contact person|Phone|GSTIN|PAN|Address|', { title: 'Vendor', detail: 'Category' }],
]

describe('pickSlots', () => {
  it.each(lists)('%s', (_name, headingList, expected) => {
    const headings = headingList.split('|')
    const slots = pickSlots(headings)
    const named = Object.fromEntries(Object.entries(slots).map(([k, i]) => [k, headings[i]]))
    expect(named).toEqual(expected)
  })
})
