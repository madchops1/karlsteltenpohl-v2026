// One focus for the whole page: the timeline entry being looked at. The
// terminal sets it (an entry scrolled to or hovered in the list, an open
// project), and the background timeline sets it while it plays on its own; the
// background glides to it and the side window shows it.
//   source 'terminal': you are looking at it; the timeline follows and holds.
//   source 'timeline': the timeline got there by itself; only the window follows.
// A terminal focus of null hands control back to the timeline.
let current = { id: null, source: null }
const subs = new Set()

export function setFocus(id, source) {
  id = id || null
  if (id === current.id && source === current.source) return
  current = { id, source }
  for (const fn of subs) fn(current)
}

export const getFocus = () => current

export function onFocus(fn) {
  subs.add(fn)
  return () => subs.delete(fn)
}
