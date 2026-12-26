import { taskMenu } from '../prototype/actions.ts'
import { bindDrag } from '../prototype/drag.ts'
import { optionsAt } from '../prototype/floating.ts'
import {deadlineConflict, escape, filterFor, focusAfter, groupPath, lanes, matchingPaths, months, notify, pathText, planned, prerequisiteLabel, refresh, statusMark, statusName} from '../prototype/model.ts'
import type {Intention, Work} from '../facts.ts'
import { openTask, route } from '../prototype/session.ts'

export type Period = 'month' | 'quarter' | 'year'
type Band = 'broader' | 'unscheduled' | 'outside'
type Placement = 'inside' | 'deadline' | Band
type Lane = { id: string; title: string; items: Work[] }
type Track = { key: string; id: string; depth: number; scope: string }
type Counts = Record<'inside' | Band, number>
type Calendar = {
  period: Period; anchor: number; q: number; first: number; step: number
  start: number; end: number; cells: { n: number; days: number }[]; title: string
}
const bands: Record<Band, string> = { broader: 'Broader target', unscheduled: 'Unscheduled', outside: 'Outside period' }
const year = 2027
const day = 86_400_000
const quarter = (month: number) => Math.ceil(month / 3)
const monthStart = (month: number) => Date.UTC(year, month - 1, 1)
const iso = (time: number) => new Date(time).toISOString().slice(0, 10)
const folded = new Set<string>()
const layouts: Partial<Record<Period, string>> = {}

function calendar(period: Period, anchor: number): Calendar {
  const q = quarter(anchor)
  const first = period === 'year' ? 1 : period === 'quarter' ? q * 3 - 2 : anchor
  const step = period === 'year' ? 12 : period === 'quarter' ? 3 : 1
  const start = monthStart(first)
  const end = monthStart(first + step)
  const cells = Array.from({ length: period === 'month' ? (end - start) / day : step }, (_, index) => {
    const n = period === 'month' ? index + 1 : first + index
    const days = period === 'month' ? 1 : (monthStart(n + 1) - monthStart(n)) / day
    return { n, days }
  })
  const title = period === 'year' ? `${year}` : `${period === 'quarter' ? `Q${q}` : months[anchor - 1]} ${year}`
  return { period, anchor, q, first, step, start, end, cells, title }
}

function dueInPeriod({ due }: Work, cal: Calendar) {
  if (!due) return false
  const time = Date.parse(due)
  return time >= cal.start && time < cal.end
}

function targetPlacement({ window }: Work, cal: Calendar): keyof Counts {
  if (!window) return 'unscheduled'
  if (window.kind === 'range') {
    return Date.parse(window.from) < cal.end && Date.parse(window.to) >= cal.start ? 'inside' : 'outside'
  }
  if (window.year !== year) return 'outside'
  if (window.kind === 'quarter') {
    if (cal.period === 'year') return 'inside'
    if (window.q !== cal.q) return 'outside'
    return cal.period === 'month' ? 'broader' : 'inside'
  }
  return window.m >= cal.first && window.m < cal.first + cal.step ? 'inside' : 'outside'
}

function date(value: string) {
  return `${Number(value.slice(8))} ${months[Number(value.slice(5, 7)) - 1].slice(0, 3)}`
}

function when(plan: Intention, full = false) {
  if (plan.kind === 'month') return `${months[plan.m - 1]}${full || plan.year !== year ? ` ${plan.year}` : ''}`
  if (plan.kind === 'quarter') return `Q${plan.q}${full || plan.year !== year ? ` ${plan.year}` : ''}`
  const from = plan.from === plan.to ? '' : `${plan.from.slice(0, 7) === plan.to.slice(0, 7) ? Number(plan.from.slice(8)) : date(plan.from)}–`
  return `${from}${date(plan.to)}${full ? ` ${plan.to.slice(0, 4)}` : ''}`
}

function periodPicker({ period, anchor, q }: Calendar) {
  if (period === 'year') return ''
  // Switching quarters at month scale keeps the same slot in the quarter.
  const quarters = [1, 2, 3, 4].map(n => {
    const month = period === 'quarter' ? n * 3 - 2 : anchor + (n - q) * 3
    const title = period === 'month' ? `Show ${months[month - 1]} ${year}` : `Show Q${n} ${year}`
    return `<button data-go="${period}" data-month="${month}" data-focus="tl-quarter-${n}" aria-pressed="${q === n}" title="${title}">Q${n}</button>`
  }).join('')
  const group = `<div class="tl-quarters gap-0.5" role="group" aria-label="Quarter in ${year}">${quarters}</div>`
  if (period === 'quarter') return group
  const adjacent = (delta: number, label: string) => {
    const month = anchor + delta
    const attrs = month < 1 || month > 12 ? 'disabled' : `data-go="month" data-month="${month}" title="${months[month - 1]} ${year}"`
    return `<button class="tl-step" data-focus="tl-step-${delta}" aria-label="${label} month" ${attrs}><i></i></button>`
  }
  const choices = [q * 3 - 2, q * 3 - 1, q * 3].map(n => `<button data-go="month" data-month="${n}" data-focus="tl-month-${n}"
    aria-pressed="${n === anchor}" aria-label="${months[n - 1]} ${year}">${months[n - 1].slice(0, 3)}</button>`).join('')
  return `${group}<div class="tl-months gap-0.5" role="group" aria-label="Month in Q${q}">${adjacent(-1, 'Previous')}${choices}${adjacent(1, 'Next')}</div>`
}

function controls(cal: Calendar) {
  const { period, cells } = cal
  const scales = ['year', 'quarter', 'month'].map(scale => `<button data-go="${scale}" data-focus="tl-${scale}"
    aria-pressed="${scale === period}">${scale[0].toUpperCase()}${scale.slice(1)}</button>`).join('')
  const pan = cells.map(({ n }) => {
    if (period === 'year' && (n - 1) % 3 !== 0 || period === 'month' && (n - 1) % 7 !== 0) return ''
    const label = period === 'year' ? `Q${quarter(n)}` : period === 'month' ? n : months[n - 1].slice(0, 3)
    return `<button data-tl-pan="${n}" data-focus="tl-pan-${n}" aria-label="Pan to ${label}">${label}</button>`
  }).join('')
  return `<div class="tl-toolbar flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1.5 text-[13px]">
    <div class="tl-scale-choice flex items-center gap-3"><strong class="text-[17px] tracking-tight">${year}</strong>
      <div class="tl-scales rounded-[5px] bg-pane p-0.5" role="group" aria-label="Time scale">${scales}</div></div>
    ${periodPicker(cal)}
    <div class="tl-jump flex-wrap gap-0.5 text-quiet" role="group" aria-label="Pan within ${cal.title}">Pan to ${pan}</div>
    <button class="ml-auto text-quiet" data-tl-layout="rows" data-focus="tl-rows">Show rows</button>
    <button class="ml-auto text-quiet" data-tl-layout="map" data-focus="tl-map">Show map</button>
  </div>`
}

function totals(cal: Calendar, counts: Counts, total: number, placements: number) {
  const categories = (Object.keys(bands) as Band[]).map(band => counts[band]
    ? `<span><b>${counts[band]}</b> ${bands[band].toLowerCase()}</span>` : '').join('')
  const shared = placements > total ? `<span title="Shared tasks appear in each matching group">${placements} placements</span>` : ''
  const inside = total !== counts.inside ? `<span title="Targets or deadlines in ${cal.title}, counted once"><b>${counts.inside}</b> in ${cal.period === 'quarter' ? `Q${cal.q}` : cal.period === 'month' ? months[cal.anchor - 1] : year}</span>` : ''
  return `<div class="tl-totals flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5 text-[13px] text-quiet" aria-live="polite">
    <span><b>${total}</b> ${total === 1 ? 'task' : 'tasks'}</span>${shared}${inside}${categories}
  </div>`
}

// One day coordinate system for ruler, Monday guides, closed ranges and drops.
function ruler({ period, cells, start, end, title, anchor }: Calendar, prefix: string) {
  const quarters = period !== 'year' ? '' : [1, 2, 3, 4].map(q => `<button data-go="quarter" data-month="${3 * q - 2}"
    data-focus="${prefix}tl-q${q}" title="Open Q${q} ${year}" aria-label="Open Q${q} ${year}">Q${q}</button>`).join('')
  const weekday = new Date(start).getUTCDay()
  const dayClass = (n: number) => {
    if (period !== 'month') return ''
    const dow = (weekday + n - 1) % 7
    return dow === 1 ? 'tl-monday' : dow === 0 || dow === 6 ? 'tl-weekend' : ''
  }
  const ticks = cells.map(({ n }) => {
    if (period !== 'month') return `<button data-go="month" data-month="${n}" data-tick="${n}" data-focus="${prefix}tl-m${n}"
      title="Open ${months[n - 1]} ${year}" aria-label="Open ${months[n - 1]} ${year}"><span>${months[n - 1].slice(0, 3)}</span><span>${months[n - 1].slice(3)}</span></button>`
    return `<span data-tick="${n}" class="${dayClass(n)}" title="${n} ${title}"><span>${'SMTWTFS'[(weekday + n - 1) % 7]}</span>${n}</span>`
  }).join('')
  let marks = ''
  let weeks = ''
  if (period === 'quarter') {
    const days = (end - start) / day
    for (let i = 0; i < days; i++) {
      const monday = (weekday + i) % 7 === 1
      const at = `style="left:${100 * i / days}%"`
      marks += `<i ${at}>${monday ? new Date(start + i * day).getUTCDate() : ''}</i>`
      if (monday && i) weeks += `<i ${at}></i>`
    }
  }
  const corner = period === 'quarter' ? 'Mondays' : period === 'month' ? months[anchor - 1] : 'Months'
  const axis = `<div class="tl-scale bg-sheet">
    <div class="tl-corner px-3 text-[13px] text-quiet"><strong class="text-ink">Work</strong><span>${corner}</span><span class="tl-retime">Set target</span></div>
    <div class="tl-axis relative">${quarters}${ticks}${marks ? `<div class="tl-ruler relative overflow-hidden" aria-hidden="true">${marks}</div>` : ''}</div>
  </div>`
  const guides = `<div class="tl-guides pointer-events-none absolute inset-0" aria-hidden="true">${cells.map(({n}) => `<i class="${dayClass(n)}"></i>`).join('')}${weeks ? `<div class="absolute inset-0">${weeks}</div>` : ''}</div>`
  return { axis, guides }
}

function placement(item: Work, lane: Track) {
  if (!item.alsoIn?.length) return item.groupId
  return matchingPaths(item, filterFor(lane.scope), lane.scope).find(path => (groupPath(path)[lane.depth]?.id ?? '') === lane.id)!
}

function task(item: Work, lane: Track, label: 'target' | 'interval' | 'deadline' | 'context' | 'undated', marks = '', continuation = '') {
  const id = escape(item.id)
  const key = `tl:${lane.key}:${id}`
  const here = placement(item, lane)
  let description = ''
  if (item.alsoIn?.length) {
    const others = [item.groupId, ...item.alsoIn].filter(path => path !== here)
    description = `Shared with ${escape(others.map(pathText).join('; '))}`
  }
  const shared = description ? `<span class="tl-shared" title="${description}">Shared</span>` : ''
  const issue = deadlineConflict(item)
  const state = statusName(item.status)
  const dependency = prerequisiteLabel(item)
  const hint = `${state} · ${dependency ? escape(dependency) + ' · ' : ''}${description ? description + ' · ' : ''}Drag to change target${item.due ? ', not deadline' : ''} · Right-click or Shift+F10 for actions`
  const status = dependency ? `<span class="text-waiting">Blocked</span>` : item.status === 'waiting' ? `<span class="text-waiting">${state}</span>` :
    item.status === 'doing' ? `<span class="text-accent">${state}</span>` : `<span class="sr-only">${state}</span>`
  const due = item.due ? `<span class="tl-due${issue ? ' tl-conflict' : ''}">Due ${date(item.due)}${issue ? ` · ${issue}` : ''}</span>` : ''
  const target = item.window ? `${when(item.window)}${continuation}` : 'not set'
  const timing = due || item.window ? `<span class="tl-when">${due ? 'Target ' : ''}${target}</span>` : ''
  const button = `<button class="tl-task tl-${label} cursor-grab select-none text-left active:cursor-grabbing" data-nav data-open="${id}" data-placement="${escape(here)}" data-focus="${key}"
    title="${hint}" aria-description="${hint}" aria-keyshortcuts="Shift+F10">
    ${marks}<span class="tl-subject">${statusMark(item.status)}<span class="tl-name text-[15px] font-medium text-ink">${escape(item.title)}</span></span>${timing}${due}${status}${shared}
  </button>`
  if (!planned(item.id)) return button
  return `<div class="tl-with-week">${button}<button class="tl-week whitespace-nowrap text-[13px] text-accent" data-week-link="${id}" data-focus="${key}:week"
    title="Open in My week" aria-label="Open ${escape(item.title)} in My week">This week</button></div>`
}

// All dates use half-open bounds on the same plane as the ruler and drops.
function extent(cal: Calendar, start: number, end: number) {
  const left = Math.max(0, (start - cal.start) / (cal.end - cal.start)) * 100
  const right = Math.max(0, (cal.end - end) / (cal.end - cal.start)) * 100
  return `--left:${left}%;--right:${right}%`
}

// The mark and its adjacent, unscaled title share one button. A deadline
// without an in-period target gets a pin, never a fabricated day of work.
function interval(item: Work, lane: Track, cal: Calendar, range?: Extract<Intention, { kind: 'range' }>) {
  const from = Date.parse(range ? range.from : item.due!)
  const to = (range ? Date.parse(range.to) : from) + day
  const before = from < cal.start
  const after = to > cal.end
  const edges = `${before ? ' · Starts earlier' : ''}${after ? ' · Continues later' : ''}`
  const left = Math.max(0, from - cal.start)
  const right = Math.max(0, cal.end - to)
  const secondary = range && dueInPeriod(item, cal)
  const stack = secondary || Math.max(left, right) < (cal.end - cal.start) / 3
  let marks = range ? `<span aria-hidden="true" class="tl-mark"><i class="tl-line${before ? ' tl-before' : ''}${after ? ' tl-after' : ''}"></i></span>` : ''
  if (!range || secondary) {
    const due = Date.parse(item.due!)
    marks += `<span aria-hidden="true" class="tl-mark tl-pin"${secondary ? ` style="${extent(cal, due, due + day)}"` : ''}></span>`
  }
  return `<div class="tl-span${left > right ? ' tl-end' : ''}${stack ? ' tl-stack' : ''}" style="${extent(cal, from, to)}">
    ${task(item, lane, range ? 'interval' : 'deadline', marks, edges)}
  </div>`
}

// Twelve months fit on the year ruler. A named, soft-edged window identifies
// a broad intention; only an exact date range receives end caps. Keep the
// task title next to its mark, never stretched to the duration of the work.
function annual(item: Work, window: Exclude<Intention, { kind: 'range' }>, lane: Track, cal: Calendar) {
  const month = window.kind === 'month'
  const first = month ? window.m : window.q * 3 - 2
  const start = monthStart(first)
  const end = monthStart(first + (month ? 1 : 3))
  const label = month ? months[window.m - 1].slice(0, 3) : `Q${window.q}`
  const band = month ? `data-bucket="${window.m}"` : `data-loose="${window.q}"`
  const mark = `<span aria-hidden="true" class="tl-mark tl-window" ${band}>${label}</span>`
  return `<div class="tl-span${first > 6 ? ' tl-end' : ''}" style="${extent(cal, start, end)}">${task(item, lane, 'target', mark)}</div>`
}

function plot(items: Work[], deadlines: Work[], lane: Track, cal: Calendar, guides: string) {
  const targets = new Map<number, string>()
  let open = ''
  let ranges = ''
  for (const item of items) {
    const window = item.window!
    if (window.kind === 'range') {
      ranges += interval(item, lane, cal, window)
    } else {
      if (item.due && dueInPeriod(item, cal)) {
        const start = Date.parse(item.due)
        const warning = deadlineConflict(item) ? ' tl-late' : ''
        ranges += `<div class="tl-date-only tl-span${start - cal.start > cal.end - start ? ' tl-end' : ''}${warning}" style="${extent(cal, start, start + day)}"><button class="tl-due-link tl-pin" data-open="${escape(item.id)}"
          data-placement="${escape(placement(item, lane))}" data-field="due" data-focus="due:${lane.key}:${escape(item.id)}"
          title="${escape(item.title)} · Due ${date(item.due)}" aria-label="Deadline of ${escape(item.title)}: ${date(item.due)}"><span class="tl-mark" aria-hidden="true"></span>Due ${date(item.due)} · ${escape(item.title)}</button></div>`
      }
      if (cal.period === 'year') ranges += annual(item, window, lane, cal)
      else if (window.kind === 'quarter' || cal.period === 'month') open += task(item, lane, 'target')
      else targets.set(window.m, (targets.get(window.m) ?? '') + task(item, lane, 'target'))
    }
  }
  for (const item of deadlines) ranges += interval(item, lane, cal)
  const dated = ranges ? `<div class="tl-dated relative py-1.5">${guides}${ranges}</div>` : ''
  const columns = targets.size ? `<div class="tl-buckets">${cal.cells.map(({ n }) =>
    `<div data-bucket="${n}" role="group" aria-label="${months[n - 1]} targets, no day set">${targets.get(n) ?? ''}</div>`).join('')}</div>` : ''
  if (!open) return dated + columns
  const key = cal.period === 'month' ? cal.anchor : cal.q
  const label = cal.period === 'month' ? `${months[key - 1]} · day open` : `Q${key} · month open`
  return `${dated}${columns}<div class="tl-loose" data-loose="${key}"><span>${label}</span><div>${open}</div></div>`
}

function context(items: Work[], lane: Track, band: Band, cal: Calendar) {
  const key = `tl:${lane.key}:${cal.title}:${band}`
  const conflicts = items.reduce((count, item) => count + Number(!!deadlineConflict(item)), 0)
  return `<details class="tl-band" data-fold="${key}" ${band === 'outside' && !conflicts ? '' : 'open'}>
    <summary data-focus="${key}">${bands[band]} <span>${items.length}</span>${conflicts ? `<span class="tl-conflict">${conflicts} date ${conflicts === 1 ? 'conflict' : 'conflicts'}</span>` : ''}</summary>
    <div>${items.map(item => task(item, lane, band === 'unscheduled' ? 'undated' : 'context')).join('')}</div>
  </details>`
}

function laneRow(lane: Lane, scope: string, cal: Calendar, groups: Map<string, Placement>, guides: string) {
  const id = lane.id || 'unfiled'
  const key = `${escape(scope)}:${escape(id)}`
  const title = escape(lane.title)
  const expanded = !folded.has(key)
  const name = id === scope ? `<strong>${title}</strong>` : `<button class="link" data-scope-link="${escape(id)}" data-focus="tl-drill:${key}">${title}</button>`
  const count = lane.items.length
  const head = `<div class="tl-heading"><div class="tl-caption" data-lane="${escape(id)}">
    <button class="tl-fold" aria-expanded="${expanded}" aria-label="${expanded ? 'Fold' : 'Expand'} ${title}" data-tl-fold="${key}" data-focus="tl-fold:${key}"><i></i></button>
    ${name}<span class="tl-count text-[13px] text-quiet">${count} ${count === 1 ? 'task' : 'tasks'}</span>
  </div></div>`
  const start = `<section class="tl-lane" aria-label="${title}">${head}`
  if (!expanded) return `${start}</section>`
  const track = { id: lane.id === scope ? '' : lane.id, depth: groupPath(scope).length, key, scope }
  const parts: Record<Placement, Work[]> = { inside: [], deadline: [], broader: [], unscheduled: [], outside: [] }
  for (const item of lane.items) parts[groups.get(item.id)!].push(item)
  const rest = (Object.keys(bands) as Band[]).map(band => parts[band].length ? context(parts[band], track, band, cal) : '').join('')
  return `${start}<div class="tl-track">${plot(parts.inside, parts.deadline, track, cal, guides)}${rest}</div></section>`
}

// A coarse target can refine a bucket. It cannot shorten an exact range or
// discard its day of month. The inspector handles deliberate precision changes.
function destination(plan: Intention | undefined, unit: 'quarter' | 'month' | 'day', n: number): Intention | string {
  if (unit === 'quarter') {
    if (plan && plan.kind !== 'quarter') return 'Drop on a month to keep precision. For a quarter, right-click the task → Change target…'
    return { kind: 'quarter', year, q: n }
  }
  if (unit === 'month' && plan?.kind !== 'range') return { kind: 'month', year, m: n }
  let start = n
  if (unit === 'month' && plan?.kind === 'range') {
    const date = Number(plan.from.slice(8))
    start = monthStart(n) + (date - 1) * day
    if (start >= monthStart(n + 1)) return `${months[n - 1]} has no day ${date}`
  }
  const duration = plan?.kind === 'range' ? Date.parse(plan.to) - Date.parse(plan.from) : 0
  if (start < monthStart(1)) return 'Range would start before 2027'
  if (start + duration >= monthStart(13)) return 'Range would end after 2027'
  return { kind: 'range', from: iso(start), to: iso(start + duration) }
}

function bindScheduling(root: HTMLElement, items: Work[], cal: Calendar) {
  const itemAt = (source: HTMLElement) => items.find(item => item.id === source.dataset.open)!
  function actions(event: Event) {
    const target = event.target as Element
    const menu = event instanceof MouseEvent || event instanceof KeyboardEvent ? event : undefined
    const task = target.closest<HTMLButtonElement>('button[data-open]') ?? target.closest('.tl-with-week')?.querySelector<HTMLButtonElement>('.tl-task')
    if (task) {
      const { open, focus, placement } = task.dataset
      const retime = () => openTask(open!, focus, 'window', '', placement)
      if (menu) taskMenu(task, itemAt(task), placement!, menu, {run: retime, label: 'Change target…'})
      else {
        event.preventDefault()
        retime()
      }
      return
    }
    if (!menu) return
    const caption = target.closest<HTMLElement>('.tl-caption')
    if (!caption) return
    event.preventDefault()
    const trigger = target.closest('button') ?? caption.querySelector('button')!
    if (trigger.popoverTargetElement) return
    const place = caption.dataset.lane!
    const box = optionsAt(trigger, place === 'unfiled' ? 'Unfiled' : pathText(place), `<div class="item-actions">
      <button data-create-in="${escape(place)}" data-focus="${escape(trigger.dataset.focus!)}">New task here</button>
    </div>`, 'bottom-start', menu)
    box.querySelector('button[data-create-in]')!.addEventListener('click', () => box.hidePopover())
  }
  root.addEventListener('contextmenu', actions)
  root.addEventListener('keydown', event => {
    if (event.key === 'ContextMenu' || event.key === 'F10' && event.shiftKey) actions(event)
  })
  root.addEventListener('task-move', actions)
  const axis = root.querySelector<HTMLElement>('.tl-axis')!
  const unit = cal.period === 'month' ? 'day' : 'month'
  // The bar drags by relative displacement, including a clipped range.
  // Its label can sit weeks away: dragging text sets the hovered start day.
  const days = (cal.end - cal.start) / day
  let grab: number | undefined
  root.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return
    grab = undefined
    const source = (event.target as Element).closest('.tl-mark:not(.tl-pin)')?.closest<HTMLElement>('.tl-interval')
    if (!source) return
    const rect = source.closest('.tl-dated')!.getBoundingClientRect()
    const plan = itemAt(source).window
    if (!rect.width || plan?.kind !== 'range') return
    grab = (event.clientX - rect.left) / rect.width * days - (Date.parse(plan.from) - cal.start) / day
  })
  // Ruler cells and broad target bands use the same precision, calendar
  // bounds and no-op checks for both discovery and the actual drop.
  function cell(plan: Intention | undefined, target: HTMLElement) {
    const { go, tick, month, bucket, loose } = target.dataset
    if (go === 'quarter') return destination(plan, 'quarter', quarter(Number(month)))
    if (go === 'month' || bucket) return destination(plan, 'month', Number(month ?? bucket))
    if (tick) return destination(plan, 'day', cal.start + (Number(tick) - 1) * day)
    if (loose) return destination(plan, cal.period === 'month' ? 'month' : 'quarter', Number(loose))
  }
  function same(plan: Intention | undefined, next: Intention) {
    if (next.kind === 'range') return plan?.kind === 'range' && plan.from === next.from && plan.to === next.to
    if (!plan || plan.kind === 'range' || plan.year !== next.year) return false
    return next.kind === 'month' ? plan.kind === 'month' && plan.m === next.m : plan.kind === 'quarter' && plan.q === next.q
  }
  bindDrag<Intention>(root, {
    source: '.tl-task', pan: '.tl-pan', ignore: '.tl-pin,.tl-due',
    label(source) {
      const item = itemAt(source)
      const lane = source.closest('.tl-lane')!
      const mark = (target: HTMLElement) => {
        const next = cell(item.window, target)
        target.toggleAttribute('data-can-drop', !!next && typeof next !== 'string' && !same(item.window, next))
      }
      axis.querySelectorAll<HTMLElement>('[data-tick], [data-go=quarter]').forEach(mark)
      lane.querySelectorAll<HTMLElement>('[data-loose], [data-bucket]').forEach(mark)
      return item.title
    },
    locate(source, hit, x) {
      const target = hit.closest<HTMLElement>('.tl-axis [data-go], .tl-month .tl-axis [data-tick], .tl-ruler, .tl-dated, [data-bucket], [data-loose]')
      if (!target || !root.contains(target) || !target.getClientRects().length) {
        return { target: axis, label: `Drop on a ${unit} in the calendar` }
      }
      const lane = target.closest('.tl-lane')
      if (lane && !lane.contains(source)) return { target, label: `Different group. Drop on a calendar ${unit} instead` }
      const item = itemAt(source)
      const plan = item.window
      let next = cell(plan, target)
      if (next === undefined) {
        const rect = target.getBoundingClientRect()
        const ruler = target.classList.contains('tl-ruler')
        const offset = (x - rect.left) / rect.width * days
        const delta = ruler || grab === undefined ? Math.floor(offset) : Math.round(offset - grab)
        const time = cal.start + delta * day
        const exact = cal.period === 'month' || grab !== undefined || cal.period === 'quarter' && (plan?.kind === 'range' || ruler)
        next = exact ? destination(plan, 'day', time) : destination(plan, 'month', new Date(time).getUTCMonth() + 1)
        if (typeof next !== 'string' && next.kind !== 'quarter') {
          const start = next.kind === 'range' ? Date.parse(next.from) : monthStart(next.m)
          const end = next.kind === 'range' ? Date.parse(next.to) + day : monthStart(next.m + 1)
          if (start >= cal.end || end <= cal.start) return { target, label: `Outside ${cal.title}. Choose a calendar ${unit}` }
          target.style.cssText = extent(cal, start, end)
        }
      }
      if (typeof next === 'string') return { target, label: next }
      const label = when(next, true)
      if (same(plan, next)) return { target, label: `Already ${label}` }
      const action = item.due ? 'Target' : plan ? 'Move to' : 'Plan for'
      const conflict = deadlineConflict({window: next, due: item.due})
      const due = item.due ? conflict ? ` · ${conflict === 'ends later' ? 'Ends after' : 'After'} ${date(item.due)} deadline` : ` · due ${date(item.due)}` : ''
      return { target, value: next, label: `${action} ${label}${due}` }
    },
    drop(source, value) {
      const item = itemAt(source)
      const prior = item.window
      const focus = source.dataset.focus!
      item.window = value
      focusAfter(focus)
      notify(`${item.title} — ${when(value, true)}`, () => {
        item.window = prior
        focusAfter(focus)
      })
      refresh()
    },
  })
}

// Arrow keys preview adjacent choices without changing the visit. Enter or
// Space activates a button through the same data-go route as a pointer.
function bindNavigation(root: HTMLElement) {
  root.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
    const button = (event.target as Element).closest('button')
    const group = button?.closest('.tl-toolbar [role=group], .tl-axis')
    if (!button || !group) return
    const buttons = [...group.querySelectorAll<HTMLButtonElement>('button:enabled')]
    const i = buttons.indexOf(button)
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : i + (event.key === 'ArrowLeft' ? -1 : 1)
    event.preventDefault()
    buttons[next]?.focus()
  })
  root.addEventListener('click', event => {
    const button = (event.target as Element).closest<HTMLButtonElement>('.tl-toolbar [data-go], .tl-axis [data-go]')
    if (!button) return
    if (button.ariaPressed === 'true') {
      event.preventDefault()
      return
    }
    const { go, month, focus } = button.dataset
    if (button.closest('.tl-axis')) {
      focusAfter(go === 'quarter' ? `tl-quarter-${quarter(Number(month))}` : `tl-month-${month}`)
    } else if (button.classList.contains('tl-step') && (month === '1' || month === '12')) {
      focusAfter(`tl-month-${month}`)
    } else focusAfter(focus!)
  })
}

export function renderTimeline(root: HTMLElement, period: Period, scope: string, items: Work[], anchor: number, sharedToolbar?: HTMLElement): void {
  const cal = calendar(period, anchor)
  const groups = new Map<string, Placement>()
  const counts = { inside: 0, broader: 0, unscheduled: 0, outside: 0 }
  for (const item of items) {
    const target = targetPlacement(item, cal)
    const group = target !== 'inside' && dueInPeriod(item, cal) ? 'deadline' : target
    groups.set(item.id, group)
    counts[group === 'deadline' ? 'inside' : group]++
  }
  const grid = cal.cells.map(({ days }) => `minmax(0,${days}fr)`).join(' ')
  const prefix = route.peer === scope ? 'peer-' : ''
  const { axis, guides } = ruler(cal, prefix)
  const tracks = lanes(scope, items, filterFor(scope))
  const placements = tracks.reduce((total, lane) => total + lane.items.length, 0)
  const rows = tracks.map(lane => laneRow(lane, scope, cal, groups, guides)).join('')
  const layout = sharedToolbar ? 'map' : layouts[period] ?? 'auto'
  const panKey = `tl:${escape(scope)}:${cal.title}:${layouts[period] ?? 'auto'}`
  root.innerHTML = `<div class="tl"><div class="tl-view tl-${period}" style="--ticks:${grid}" data-layout="${layout}">
    ${sharedToolbar ? '' : controls(cal)}
    <div class="tl-axis-pan" data-pan="${panKey}:axis">${axis}</div>
    <div class="tl-pan" data-pan="${panKey}" data-focus="${prefix}tl-calendar" role="region" aria-label="${cal.title} planning windows" tabindex="0">
      <div class="tl-canvas">${rows || '<p class="blank">No tasks match this map.</p>'}</div>
    </div>
    ${totals(cal, counts, items.length, placements)}
  </div></div>`
  bindNavigation(root)
  if (sharedToolbar) {
    if (!prefix) {
      sharedToolbar.insertAdjacentHTML('afterbegin', controls(cal))
      bindNavigation(sharedToolbar)
    }
    root.closest('[data-map-tile]')!.querySelector('header')!.append(root.querySelector('.tl-totals')!)
  }
  // The ruler stays sticky even when a narrow pane needs a local scroll.
  // Focus and trackpad can pan either one.
  const pan = root.querySelector<HTMLElement>('.tl-pan')!
  const scale = root.querySelector<HTMLElement>('.tl-axis-pan')!
  pan.addEventListener('scroll', () => {
    scale.scrollLeft = pan.scrollLeft
    pan.style.setProperty('--tl-scroll', `${pan.scrollLeft}px`)
  })
  scale.addEventListener('scroll', () => { pan.scrollLeft = scale.scrollLeft })
  function panTo(tick: number) {
    scale.scrollLeft = pan.scrollLeft = scale.querySelector<HTMLElement>(`[data-tick="${tick}"]`)!.offsetLeft
  }
  if (!sharedToolbar && period === 'year') panTo(cal.q * 3 - 2)
  root.addEventListener('click', event => {
    const button = (event.target as Element).closest('button')
    if (!button) return
    const { tlFold, tlLayout, tlPan } = button.dataset
    if (tlFold) {
      if (folded.has(tlFold)) folded.delete(tlFold)
      else folded.add(tlFold)
      focusAfter(`tl-fold:${tlFold}`)
      refresh()
    } else if (tlLayout) {
      layouts[period] = tlLayout
      focusAfter(tlLayout === 'rows' ? 'tl-map' : 'tl-rows')
      refresh()
    } else if (tlPan) {
      panTo(Number(tlPan))
    }
  })
  bindScheduling(root, items, cal)
}
