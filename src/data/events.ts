// Event money and guest totals, kept out of the Events page so the BDM dashboard can use them
// without loading that page.
import { DOC, purchasesOf } from './db'
import { LEADS } from './store'
import type { Lead } from './types'

export type Expense = { label: string; on: boolean; amount: number; note: string }
export type Ev = {
  id: string
  name: string
  date: string
  host: string
  venue: string
  notes: string
  sharedWith: string[]
  /** Who works the event on the day. Older events have none. */
  staff?: string[]
  came: string[]
  walkIns: number
  expenses: Expense[]
  /** Who created it; the server sets it. */
  by?: string
}

export const isRef = (l: Lead) => !!l.refBy || l.source === 'Reference'
/**
 * What this lead bought that counts for the event: purchases recorded against it. A purchase saved before
 * purchases had a source counts for the lead's event only if made on or after the event day, so tagging an
 * old customer as a guest does not hand the event what they bought months earlier.
 */
export const boughtForEvent = (l: Lead, ev: Ev) =>
  purchasesOf(DOC.leads[l.id])
    .filter((p) => p.eventId === ev.id || (!p.eventId && !p.source && l.event === ev.id && (!p.at || p.at.slice(0, 10) >= ev.date)))
    .reduce((n, p) => n + p.amount, 0)

/** Guests, references, money in and out, for one event. */
export function eventTotals(ev: Ev) {
  const tagged = LEADS.filter((l) => l.event === ev.id || purchasesOf(DOC.leads[l.id]).some((p) => p.eventId === ev.id))
  const guests = tagged.filter((l) => !isRef(l))
  const refs = tagged.filter(isRef)
  const spent = ev.expenses.reduce((n, x) => n + (x.on ? x.amount : 0), 0)
  const business = tagged.reduce((n, l) => n + boughtForEvent(l, ev), 0)
  const refBusiness = refs.reduce((n, l) => n + boughtForEvent(l, ev), 0)
  return {
    guests,
    refs,
    spent,
    business,
    refBusiness,
    sales: tagged.filter((l) => boughtForEvent(l, ev) > 0).length,
    refSales: refs.filter((l) => boughtForEvent(l, ev) > 0).length,
    came: ev.came.length + ev.walkIns,
    ret: spent ? business / spent : 0,
  }
}
