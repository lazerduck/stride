'use strict'
const $ = (s) => document.querySelector(s)
const html = (s, t) => {
  $(s).innerHTML = t
}
const esc = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
const icon = (name, size = 18) =>
  `<svg class="icon" aria-hidden="true" width="${size}" height="${size}"><use href="/icons.svg#${name}"/></svg>`
const runIcon = `<svg class="icon" width="21" height="21" viewBox="0 0 24 24" aria-hidden="true"><circle cx="16.5" cy="4" r="2"/><path d="m5 11 3-4 5 1 3 4h4M13 8l-3 6 5 2 1 6M10 14l-3 4H2"/></svg>`
const tabs = {
  overview: 'Overview',
  running: 'Running',
  steps: 'Steps',
  activities: 'Activities',
  recovery: 'Recovery',
}
const types = {
  running: ['Run / walk', 'run', 'lime'],
  walking: ['Walk', 'footprints', 'sky'],
  hiking: ['Hike', 'mountain', 'apricot'],
  boating_v2: ['Boating', 'waves', 'teal'],
  kayaking_v2: ['Kayaking', 'waves', 'lilac'],
  cycling: ['Ride', 'bike', 'rose'],
}
const isRun = (a) =>
  a.type.includes('running') || ['run', 'trail_run', 'track_run', 'treadmill_run'].includes(a.type)
const onFoot = (a) => isRun(a) || ['walking', 'hiking', 'speed_walking'].includes(a.type)
const typeInfo = (a) =>
  types[a.type] || [
    a.type
      .replace(/_v\d+$/, '')
      .replaceAll('_', ' ')
      .replace(/^./, (x) => x.toUpperCase()),
    isRun(a) ? 'run' : a.ride ? 'bike' : 'activity',
    isRun(a) ? 'lime' : a.ride ? 'rose' : 'sky',
  ]
const badge = (a) => {
  const [, sym, c] = typeInfo(a)
  return `<span class="badge ${c}">${sym === 'run' ? runIcon : icon(sym, 20)}</span>`
}
const valid = (n) => typeof n === 'number' && Number.isFinite(n)
const sum = (a, k) => a.reduce((n, x) => n + (x[k] || 0), 0)
const avg = (a, k) => {
  const b = a.filter((x) => valid(x[k]))
  return b.length ? sum(b, k) / b.length : null
}
const fmt = (n, p = 0) =>
  valid(n) ? n.toLocaleString('en-GB', { minimumFractionDigits: p, maximumFractionDigits: p }) : '–'
const km = (n, p = 2) => (valid(n) ? fmt(n / 1000, p) : '–')
const two = (n) => String(n).padStart(2, '0')
const duration = (n) => {
  if (!valid(n)) return '–'
  n = Math.round(n)
  return (
    (n >= 3600 ? Math.floor(n / 3600) + ':' + two(Math.floor(n / 60) % 60) : Math.floor(n / 60)) +
    ':' +
    two(n % 60)
  )
}
const hours = (n) =>
  !valid(n) ? '–' : Math.floor(Math.round(n / 60) / 60) + 'h ' + two(Math.round(n / 60) % 60) + 'm'
const pace = (m, s) => (m > 0 && s > 0 ? (s * 1000) / m : null)
const dt = (d) => new Date(d + 'T12:00:00Z')
const add = (d, n) => new Date(+dt(d) + n * 86400000).toISOString().slice(0, 10)
const monday = (d) => add(d, -((dt(d).getUTCDay() + 6) % 7))
const date = (d, style = 'short') =>
  dt(d).toLocaleDateString('en-GB', {
    timeZone: 'UTC',
    ...{
      short: { day: 'numeric', month: 'short' },
      full: { day: 'numeric', month: 'short', year: 'numeric' },
      day: { weekday: 'short' },
      long: { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' },
      month: { month: 'short', year: 'numeric' },
    }[style],
  })
const range = (a, b) => date(a) + ' – ' + date(b, 'full')
const recent = (a, n, end = through) => a.filter((r) => r.date >= add(end, 1 - n) && r.date <= end)
const metric = (label, value, unit = '') =>
  `<div class="metric"><span>${label}</span><strong>${value} <small>${unit}</small></strong></div>`
const head = (title, aside = '') => `<div class="row"><h2>${title}</h2>${aside}</div>`
const tip = (text) => `data-tip="${esc(text)}" aria-label="${esc(text)}"`
const diff = (a, b, postfix = '') => {
  if (!valid(a) || !valid(b) || b <= 0) return '<span class="muted">No prior data</span>'
  const v = Math.round((a / b - 1) * 100)
  return `<span class="delta ${v > 0 ? 'positive' : v < 0 ? 'negative' : ''}">${icon(v > 0 ? 'trending-up' : v < 0 ? 'trending-down' : 'minus', 15)}${Math.abs(v)}%</span> ${postfix}`
}
const options = (name, choices, selected) =>
  `<select aria-label="${name}" data-select="${name}">${Object.entries(choices)
    .map(
      ([v, k]) => `<option value="${esc(v)}" ${String(selected) === v ? 'selected' : ''}>${esc(k)}</option>`,
    )
    .join('')}</select>`
const group = (name, choices, selected) =>
  `<div class="group" role="group" aria-label="${name}">${Object.entries(choices)
    .map(([v, k]) => `<button data-${name}="${v}" aria-pressed="${String(selected) === v}">${k}</button>`)
    .join('')}</div>`
let snapshot, days, acts, through, runs, rides, byDate, page, lastUpdated
let period = 28,
  ridePeriod = 28,
  runMode = 'runSec',
  stepBack = 0,
  sport = 'all',
  month = 'all',
  runWeeks = 8,
  wellness = 'sleepSec',
  compareA,
  compareB
const periods = () => group('period', { 7: '7D', 28: '28D', 90: '90D', 365: '1Y' }, period)
const jump = (target, link) => `<a href="#${target}" class="link">${link}${icon('arrow-right', 16)}</a>`
function mast(title, sub, controls = '') {
  return `<div class="mast"><div><h1>${title}</h1><p>${sub}</p></div>${controls}</div>`
}
function contour() {
  return `<svg class="topo" aria-hidden="true" viewBox="0 0 400 180" preserveAspectRatio="none">${Array.from({ length: 34 }, (_, i) => `<path d="M ${40 + i * 7} -30 C ${50 + i * 10} ${100 + i * 1.6} ${180 + i * 4} ${10 + i * 2.3} ${198 + i * 6} ${96 + i * 2} S ${350 + i * 6} ${124 + i * 2} 450 ${225 - i * 1.5}"/>`).join('')}</svg>`
}
function spark(values) {
  const good = values.filter(valid)
  if (good.length < 2) return ''
  const lo = Math.min(...good),
    hi = Math.max(...good),
    points = values.map((v, i) =>
      valid(v) ? [(i / (values.length - 1)) * 116 + 2, 34 - (30 * (v - lo)) / (hi - lo || 1)] : null,
    )
  const paths = []
  points.forEach((p, i) => {
    if (p) {
      if (!points[i - 1]) paths.push([])
      paths.at(-1).push(p.join(','))
    }
  })
  return `<svg class="spark" aria-hidden="true" viewBox="0 0 120 40" preserveAspectRatio="none">${paths.map((line) => `<polyline points="${line.join(' ')}"/>`).join('')}</svg>`
}
function stepCard() {
  const d = add(through, -stepBack),
    day = byDate.get(d) || {},
    { steps, goal } = day
  const pct = goal && valid(steps) ? (steps / goal) * 100 : null
  const dates = Array.from({ length: 7 }, (_, i) => add(d, i - 6)),
    max = Math.max(1, ...dates.map((k) => byDate.get(k)?.steps || 0))
  return `<section class="panel step sky">${head('Step goal', group('step', { 0: 'Latest', 1: 'Previous' }, stepBack))}
    <div class="stepmain"><div class="ring"><svg viewBox="0 0 160 160" aria-hidden="true">
    <circle cx="80" cy="80" r="76" fill="none" stroke="#52616e" stroke-width="5" stroke-dasharray="1.5 6.46"/>
    <circle cx="80" cy="80" r="63" fill="none" stroke="#2c3a45" stroke-width="13"/>
    <circle cx="80" cy="80" r="63" fill="none" stroke="currentColor" stroke-width="13" stroke-linecap="round" pathLength="100" stroke-dasharray="${Math.min(pct || 0, 100)} 100" transform="rotate(-90 80 80)"/></svg>
    <div>${icon('footprints', 24)}<b>${valid(pct) ? Math.floor(pct) + '%' : '–'}</b></div></div>
    <div class="steptext"><span>${date(d, 'day')}, ${date(d)}</span><strong>${fmt(steps)}</strong><span>of ${fmt(goal)} steps</span>
    <small>${!valid(pct) ? 'No goal data' : pct >= 100 ? 'Goal reached' : fmt(goal - steps) + ' to go'}</small></div></div>
    <div class="miniweek">${dates
      .map((k) => {
        const x = byDate.get(k),
          hit = x?.steps >= x?.goal
        return `<button data-date="${k}" ${tip(date(k) + ' · ' + fmt(x?.steps) + ' steps')}><i class="${hit ? 'hit' : ''}" style="height:${Math.max(3, ((x?.steps || 0) * 100) / max)}%"></i><span>${date(k, 'day')}</span></button>`
      })
      .join('')}</div></section>`
}
function weeksFor(n) {
  const end = monday(through),
    first = runs.length ? monday(runs.at(-1).date) : end
  const count = Math.min(n, Math.max(2, 1 + Math.round((dt(end) - dt(first)) / 604800000)))
  return Array.from({ length: count }, (_, i) => {
    const start = add(end, 7 * (i - count + 1)),
      list = runs.filter((a) => a.date >= start && a.date < add(start, 7))
    const detected = list.filter((a) => valid(a.runM) && valid(a.runSec))
    const runM = sum(detected, 'runM'),
      runSec = sum(detected, 'runSec')
    return {
      date: start,
      list,
      runM,
      runSec,
      pace: pace(runM, runSec),
      metres: sum(list, 'metres'),
      count: detected.length,
    }
  })
}
const modes = { runSec: 'Run time', runM: 'Run distance', pace: 'Run pace', metres: 'Full distance' }
const showRun = (v, mode) =>
  !valid(v)
    ? '–'
    : ['runM', 'metres'].includes(mode)
      ? km(v) + ' km'
      : mode === 'pace'
        ? duration(v) + ' /km'
        : duration(v)
function weekChart(full = false) {
  const mode = full ? runMode : 'runSec',
    weeks = weeksFor(full ? runWeeks : 8)
  const showPrior = !weeks.at(-1).list.length && weeks.at(-2).list.length > 0
  const focus = weeks.length - (showPrior ? 2 : 1)
  const last = weeks[focus],
    prev = weeks[focus - 1],
    partial = through !== add(last.date, 6) && !showPrior
  const unit = { runM: 'km', runSec: 'min', metres: 'km', pace: '/km' }[mode]
  const present = (w) => (mode === 'metres' || !w.list.length || w.count === w.list.length ? w[mode] : null)
  const values = weeks.map(present),
    high = Math.max(1, ...values.filter(valid))
  const top =
    mode === 'runSec'
      ? Math.ceil(high / 300) * 300
      : mode === 'pace'
        ? Math.ceil(high / 60) * 60
        : Math.ceil(high / 1000) * 1000
  const readTick = (n) =>
    mode === 'runSec'
      ? fmt(n / 60, Number.isInteger(n / 60) ? 0 : 1)
      : mode === 'pace'
        ? duration(n)
        : fmt(n / 1000, Number.isInteger(n / 1000) ? 0 : 2)
  const v = present(last),
    weekly =
      mode === 'pace'
        ? 'Running pace'
        : mode === 'metres'
          ? 'Run / walk distance'
          : mode === 'runM'
            ? 'Running distance'
            : 'Running time'
  const b = prev ? present(prev) : null
  const compare =
    partial || !valid(v) || !b
      ? showPrior
        ? 'Last week'
        : partial
          ? 'Week in progress'
          : 'Weekly total'
      : mode === 'pace'
        ? Math.abs(Math.round(v - b)) +
          's /km ' +
          (v > b ? 'slower' : v < b ? 'faster' : 'change') +
          ' vs prior week'
        : diff(v, b, 'vs prior week')
  return `<section class="panel hero lime">${contour()}${head(full ? 'Weekly progress' : 'Running progress', full ? options('Chart metric', modes, mode) : jump('running', 'Explore runs'))}
    <div class="heroStat"><strong>${showRun(v, mode).split(' ')[0]}</strong> <span>${unit}</span><div>${compare}</div></div>
    <p>${weekly} ${showPrior ? 'last week' : partial ? 'this week so far' : 'this week'} · ${last.list.length} session${last.list.length === 1 ? '' : 's'}</p>
    <div class="weekplot ${weeks.length > 12 ? 'dense' : ''}">
    ${[0, 1, 2, 3, 4].map((i) => `<div class="guide" style="bottom:${i * 25}%"><span>${readTick((i / 4) * top)}</span></div>`).join('')}
    <div class="bars">${weeks
      .map((w, i) => {
        const val = present(w)
        const label = date(w.date) + ' · ' + showRun(val, mode) + ' · ' + w.list.length + ' sessions'
        return `<button ${tip(label)} data-week="${w.date}"><i style="height:${Math.max(1, ((val || 0) / top) * 100)}%" class="${i === focus ? 'now' : ''}"></i>
      <span>${weeks.length <= 12 || i % Math.ceil(weeks.length / 7) === 0 ? date(w.date) : ''}</span></button>`
      })
      .join('')}</div></div>
    ${full ? `<div class="note">Weeks start Monday. ${mode === 'metres' ? 'Full sessions include warm-ups and walking.' : 'Only Garmin-detected running segments count. Pace is weighted by distance.'} Select a week for its sessions.</div>` : ''}
    </section>`
}
function statCard(label, sym, c, value, sub, series, link) {
  return `<a href="#${link}" class="panel stat ${c}"><div>${icon(sym)}${label}</div><strong>${value}</strong><div class="statfoot"><span>${sub}</span>${spark(series)}</div></a>`
}
function buckets(data, key) {
  const width = Math.ceil(data.length / 28)
  return Array.from({ length: Math.ceil(data.length / width) }, (_, i) =>
    avg(data.slice(i * width, (i + 1) * width), key),
  )
}
function stats() {
  const d = recent(days, period),
    activities = recent(acts, period)
  const totals = d.map((x) => {
    const list = activities.filter((a) => a.date === x.date)
    return { time: sum(list, 'seconds'), dist: sum(list.filter(onFoot), 'metres') }
  })
  const stepDays = d.filter((x) => valid(x.steps) && x.goal),
    goals = stepDays.filter((x) => x.steps >= x.goal)
  return `<div class="sectionrow">${head('Last ' + period + ' days', periods())}</div><div class="grid four">
    ${statCard('Daily steps', 'footprints', 'sky', fmt(avg(d, 'steps')), goals.length + '/' + stepDays.length + ' goals hit', buckets(d, 'steps'), 'steps')}
    ${statCard('Distance on foot', 'route', 'lime', km(sum(totals, 'dist'), 1) + ' <small>km</small>', 'Recorded sessions', buckets(totals, 'dist'), 'activities')}
    ${statCard('Activity time', 'timer', 'apricot', hours(sum(activities, 'seconds')), activities.length + ' sessions', buckets(totals, 'time'), 'activities')}
    ${statCard('Average sleep', 'moon', 'lilac', hours(avg(d, 'sleepSec')), d.filter((x) => valid(x.sleepSec)).length + ' nights', buckets(d, 'sleepSec'), 'recovery')}
  </div>`
}
function table(list, running = false) {
  if (!list.length) return '<p class="blank">No sessions recorded in this selection.</p>'
  return `<div class="table ${running ? 'runTable' : ''}"><div class="tr th"><span>Session</span><span>Distance</span><span>Duration</span>
    ${running ? '<span>Run only</span><span>Run pace</span>' : '<span>Avg HR</span>'}<span></span></div>
    ${list
      .map(
        (a) => `<button class="tr" data-activity="${acts.indexOf(a)}">
      <span class="identity">${badge(a)}<span><b>${esc(typeInfo(a)[0])}</b><small>${date(a.date)} · ${esc(a.time)}</small></span></span>
      <span>${km(a.metres)} <small>km</small></span><span>${duration(a.seconds)}</span>
      ${running ? `<span class="lime text">${km(a.runM)} <small>km</small></span><span>${duration(pace(a.runM, a.runSec))}<small> /km</small></span>` : `<span>${fmt(a.avgHR)} <small>bpm</small></span>`}
      ${icon('chevron-right', 16)}</button>`,
      )
      .join('')}</div>`
}
const healthKeys = {
  sleepSec: ['Sleep', 'moon', 'lilac', 'h'],
  restHR: ['Resting heart rate', 'heart-pulse', 'rose', 'bpm'],
  hrv: ['Overnight HRV', 'activity', 'sky', 'ms'],
  stress: ['Stress', 'wind', 'apricot', '/100'],
  batteryHigh: ['Body Battery high', 'battery-charging', 'lime', '/100'],
  vo2: ['VO₂ max', 'gauge', 'teal', 'ml/kg/min'],
}
function recoveryRows(item) {
  return Object.entries(healthKeys)
    .filter(([k]) => k !== 'vo2' || valid(item[k]))
    .map(
      ([k, [name, sym, c, u]]) =>
        `<div class="healthrow ${c}">${icon(sym)}<span>${name}</span><b>${k === 'sleepSec' ? hours(item[k]) : fmt(item[k], k === 'vo2' ? 1 : 0)} <small>${k === 'sleepSec' ? '' : u}</small></b></div>`,
    )
    .join('')
}
const cyclingSpeed = (a) =>
  a.avgSpeedKmh ?? (a.metres > 0 && a.seconds > 0 ? (3.6 * a.metres) / a.seconds : null)
const totalKnown = (items, key) => (items.some((x) => valid(x[key])) ? sum(items, key) : null)
function cyclingCard() {
  const chosen = recent(rides, 28)
  const values = chosen.length ? chosen : rides.slice(0, 1)
  const label = chosen.length
    ? chosen.length + (chosen.length === 1 ? ' ride' : ' rides') + ' · 28 days'
    : rides.length
      ? 'Last ride · ' + date(rides[0].date, 'full')
      : 'No rides synced yet'
  return `<a class="panel bikecard rose" href="#cycling" aria-label="Explore cycling">
    <div class="bikeheading"><span class="badge">${icon('bike', 23)}</span><div><h2>Cycling</h2><small>${label}</small></div></div>
    ${values.length ? `<div class="ridefigures">${metric('Distance', km(totalKnown(values, 'metres')), 'km')}${metric('Ride time', duration(totalKnown(values, 'seconds')))}${metric('Climbing', fmt(totalKnown(values, 'ascentM')), 'm')}</div>` : ''}
    ${icon('chevron-right', 20)}</a>`
}
function rideExtras(a) {
  return [
    ['Max speed', a.maxSpeedKmh, 'km/h', 1],
    ['Cadence', a.bikeCadence, 'rpm', 0],
    ['Power', a.avgPowerW, 'W', 0],
    ['Moving time', a.movingSeconds, '', 0],
  ]
    .filter(([, v]) => valid(v) && v > 0)
    .map(([name, v, u, n]) => metric(name, u ? fmt(v, n) : duration(v), u))
    .join('')
}
function cycling() {
  const list = recent(rides, ridePeriod),
    a = list[0]
  const top =
    `<a class="link back" href="#overview">${icon('arrow-left', 16)} Overview</a>` +
    mast(
      'Cycling',
      range(add(through, 1 - ridePeriod), through),
      group('ridespan', { 7: '7D', 28: '28D', 90: '90D', 365: '1Y' }, ridePeriod),
    )
  if (!a)
    return (
      top +
      `<section class="panel loading">${icon('bike', 32)}<h3>No rides in this period</h3><p>${rides.length ? 'Choose a longer range or view the last recorded ride.' : 'Sync your watch with Garmin Connect, then choose Sync now.'}</p>
    ${rides.length ? `<button class="secondary" data-activity="${acts.indexOf(rides[0])}">Last ride · ${date(rides[0].date, 'full')}</button>` : ''}</section>`
    )
  return (
    top +
    `<div class="grid pair">
    <section class="panel hero ridehero rose">${contour()}${head('Latest ride', `<button class="link" data-activity="${acts.indexOf(a)}">Ride details ${icon('arrow-up-right', 16)}</button>`)}
    <div class="heroStat"><strong>${km(a.metres)}</strong><span>km</span></div>
    <p>${date(a.date, 'long')} · ${esc(a.time)}</p>
    <div class="metrics">${metric('Ride time', duration(a.seconds))}${metric('Average speed', fmt(cyclingSpeed(a), 1), 'km/h')}${metric('Climbing', fmt(a.ascentM), 'm')}${metric('Average heart rate', fmt(a.avgHR), 'bpm')}</div></section>
    <section class="panel ridezones">${head('Latest effort', icon('heart-pulse', 21))}
    <div class="metrics">${metric('Max heart rate', fmt(a.maxHR), 'bpm')}${metric('Energy', fmt(a.kcal), 'kcal')}</div>
    ${heartZones(a) || '<p>Garmin did not report heart rate zones.</p>'}</section>
  </div>
  <div class="panel totals below">${metric('Rides', list.length)}${metric('Total distance', km(totalKnown(list, 'metres')), 'km')}${metric('Total time', duration(totalKnown(list, 'seconds')))}${metric('Total climbing', fmt(totalKnown(list, 'ascentM')), 'm')}</div>
  <section class="panel below">${head('Ride log', `<span class="muted">Last ${ridePeriod} days</span>`)}${table(list)}</section>`
  )
}
function heartZones(a) {
  const zones = a.zonesSec || [],
    total = zones.reduce((s, n) => s + (n || 0), 0)
  return total
    ? `<h3>Heart rate zones</h3><div class="zones">${zones.map((n, i) => `<div class="${['lilac', 'sky', 'lime', 'apricot', 'rose'][i]}"><span>Zone ${i + 1}</span><div class="split"><i style="width:${((n || 0) * 100) / total}%"></i></div>${duration(n)}</div>`).join('')}</div>`
    : ''
}

function overview() {
  return (
    mast(
      'Overview',
      date(through, 'long'),
      `<div class="device">${icon('watch')} ${esc(snapshot.device || 'Garmin Connect')}</div>`,
    ) +
    `<div class="grid pair mainpair"><div class="sportstack">${weekChart()}${cyclingCard()}</div>${stepCard()}</div>${stats()}
    <div class="grid pair below"><section class="panel">${head('Recent activities', jump('activities', 'View all'))}${table(acts.slice(0, 5))}</section>
    <section class="panel">${head('Recovery', jump('recovery', 'See trends'))}<div class="healthrows">${recoveryRows(days.at(-1) || {})}</div></section></div>`
  )
}
function split(a) {
  const items = [
    ['Running', a.runSec, 'lime'],
    ['Walking', a.walkSec, 'sky'],
    ['Standing', a.standSec, 'muted'],
  ]
  if (!items.some((x) => valid(x[1])))
    return '<p>Garmin did not supply run / walk splits for this session.</p>'
  const total = items.reduce((n, x) => n + (x[1] || 0), 0)
  return `<div class="split">${items.map(([, t, c]) => (t ? `<i class="${c}" style="width:${(100 * t) / total}%"></i>` : '')).join('')}</div>
    <div class="legend">${items.map(([l, t, c]) => (valid(t) ? `<span class="${c}"><i></i>${l} <b>${duration(t)}</b></span>` : '')).join('')}</div>`
}
function latestRun(a) {
  return `<section class="panel latest">${head('Latest session', `<button class="link" data-activity="${acts.indexOf(a)}">Details ${icon('arrow-up-right', 16)}</button>`)}
   <p>${date(a.date, 'long')}</p><div class="metrics">${metric('Full session', km(a.metres), 'km')}${metric('Running only', km(a.runM), 'km')}</div>
   ${split(a)}<div class="metrics">${metric('Running pace', duration(pace(a.runM, a.runSec)), '/km')}${metric('Longest run segment', fmt(a.longestRunM), 'm')}</div></section>`
}
function comparePanel() {
  const choices = Object.fromEntries(
    runs.map((a, i) => [i, date(a.date, 'full') + ' · ' + km(a.metres) + ' km']),
  )
  const a = runs[compareA],
    b = runs[compareB]
  const fields = [
    ['Session distance', 'metres', (x) => km(x) + ' km'],
    ['Running distance', 'runM', (x) => km(x) + ' km'],
    ['Running time', 'runSec', duration],
    ['Running pace', 'pace', (x) => duration(x) + ' /km'],
    ['Longest running segment', 'longestRunM', (x) => fmt(x) + ' m'],
    ['Running cadence', 'runCadence', (x) => fmt(x) + ' spm'],
    ['Avg HR, full session', 'avgHR', (x) => fmt(x) + ' bpm'],
  ]
  const get = (x, k) => (k === 'pace' ? pace(x.runM, x.runSec) : x[k])
  return `<section class="panel comparison below">${head('Compare sessions', icon('chart-no-axes-combined', 21))}
    <div class="compare pick"><span>Choose two workouts</span>${options('Earlier selection', choices, compareA)}${options('Later selection', choices, compareB)}</div>
    ${fields
      .map(([l, k, f]) => {
        const m = get(a, k),
          n = get(b, k)
        return `<div class="compare"><span>${l}</span>${[m, n].map((v, i) => `<b class="${i ? 'lime' : 'sky'}">${valid(v) ? f(v) : '–'}<i style="width:${valid(v) ? Math.round((100 * v) / Math.max(m || 0, n || 0, 1)) : 0}%"></i></b>`).join('')}</div>`
      })
      .join(
        '',
      )}<p class="note">Workouts can have different intervals. Compare similar sessions to judge changes in pace.</p></section>`
}
function running() {
  if (!runs.length) return mast('Running', 'No running sessions synced yet.')
  const weeks = weeksFor(runWeeks),
    list = weeks.flatMap((w) => w.list).sort((a, b) => acts.indexOf(a) - acts.indexOf(b))
  const splits = list.filter((a) => a.runM && a.runSec),
    count = weeks.filter((w) => w.list.length).length
  const m = sum(splits, 'runM'),
    t = sum(splits, 'runSec')
  return (
    mast(
      'Running',
      range(weeks[0].date, through),
      options(
        'Training window',
        { 8: 'Last 8 weeks', 12: 'Last 12 weeks', 26: 'Last 26 weeks', 52: 'Last 52 weeks' },
        runWeeks,
      ),
    ) +
    `<div class="panel streak">${runIcon}<span><b>${list.length} sessions</b> across ${count} active weeks${weeks.length > 1 && weeks.every((w) => w.list.length === weeks[0].list.length) && count ? ' · ' + weeks[0].list.length + ' per week' : ''}</span><span>Running segments available for ${splits.length} of ${list.length}</span></div>
    <div class="grid pair">${weekChart(true)}${latestRun(runs[0])}</div>
    <div class="panel totals below">${metric('Full sessions', km(sum(list, 'metres')), 'km')}${metric('Running only', m ? km(m) : '–', 'km')}${metric('Running time', t ? duration(t) : '–')}${metric('Running pace', duration(pace(m, t)), '/km')}</div>
    ${runs.length >= 2 ? comparePanel() : ''}
    <section class="panel below">${head('Run / walk log', '<span class="muted">' + list.length + ' sessions</span>')}${table(list, true)}</section>`
  )
}
function steps() {
  const data = recent(days, period),
    recorded = data.filter((x) => valid(x.steps))
  const top = recorded.reduce((best, x) => (!best || best.steps < x.steps ? x : best), null)
  const max = Math.max(1, ...data.map((x) => Math.max(x.goal || 0, x.steps || 0)))
  const hit = (x) => valid(x.steps) && x.goal > 0 && x.steps >= x.goal
  let streak = 0,
    best = 0,
    previous = ''
  for (const x of data) {
    streak = hit(x) ? (previous && x.date === add(previous, 1) ? streak + 1 : 1) : 0
    best = Math.max(streak, best)
    previous = x.date
  }
  const goals = recorded.filter((x) => x.goal > 0)
  const year = recent(days, 365)
  const weekDays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
  const groups = weekDays.map((d) => ({
    d,
    v: avg(
      recorded.filter((x) => date(x.date, 'day') === d),
      'steps',
    ),
  }))
  const high = Math.max(1, ...groups.map((x) => x.v || 0))
  return (
    mast('Steps', range(add(through, 1 - period), through) + ' · Latest day in progress', periods()) +
    `<div class="panel totals">${metric('Total steps', fmt(sum(recorded, 'steps')))}${metric('Daily average', fmt(avg(recorded, 'steps')))}
    ${metric('Goals reached', goals.filter(hit).length + ' / ' + goals.length, 'days')}${metric('Longest goal streak', best, best === 1 ? 'day' : 'days')}</div>
    <section class="panel below trend sky">${head('Steps by day', '<div class="legend"><span class="sky"><i></i>Goal met</span><span class="targetmark">Daily goal</span></div>')}
    <div class="scroll"><div class="trendplot stepplot" style="min-width:${data.length * 10}px">${data
      .map((x, i) => {
        const show = i % Math.ceil(data.length / 7) === 0
        return `<button data-date="${x.date}" ${tip(date(x.date, 'full') + ' · ' + fmt(x.steps) + ' steps · Goal ' + fmt(x.goal))}>
       <i class="${hit(x) ? 'hit' : ''}" style="height:${valid(x.steps) ? (100 * x.steps) / max : 0}%"></i>
       ${x.goal ? `<em style="bottom:${(x.goal * 100) / max}%"></em>` : ''}<span>${show ? date(x.date) : ''}</span></button>`
      })
      .join('')}</div></div>
    <div class="calfoot"><span>${top ? 'Best day · ' + date(top.date, 'full') + ' · ' + fmt(top.steps) + ' steps' : 'No recorded steps'}</span><span>Select a day for details</span></div></section>
    <section class="panel below sky">${head('Step calendar', '<span class="muted">Last 365 days</span>')}${calendar(year, true)}
    <div class="calfoot"><span>${fmt(sum(year, 'steps'))} steps across ${year.filter((x) => valid(x.steps)).length} days</span><span class="steplegend">Goal <i class="step1"></i> &lt;50% <i class="step2"></i> 50–99% <i class="step3"></i> 100%+</span></div></section>
    <div class="grid pair below"><section class="panel sky">${head('Average by weekday', '<span class="muted">' + period + ' days</span>')}
    <div class="stages">${groups.map((x) => `<div class="weekday"><span>${x.d}</span><div class="split"><i style="width:${(100 * (x.v || 0)) / high}%"></i></div>${fmt(x.v)}</div>`).join('')}</div></section>
    <section class="panel">${head('Top days')}<div class="bestdays">${[...recorded]
      .sort((a, b) => b.steps - a.steps)
      .slice(0, 5)
      .map(
        (x) =>
          `<button data-date="${x.date}"><span>${date(x.date, 'day')}, ${date(x.date, 'full')}</span><b>${fmt(x.steps)}</b>${icon('chevron-right', 16)}</button>`,
      )
      .join('')}</div></section></div>`
  )
}
function calendar(list, stepMode = false) {
  const totals = new Map()
  for (const a of list) totals.set(a.date, (totals.get(a.date) || 0) + 1)
  const d0 = monday(add(through, -364)),
    rows = []
  for (let k = d0; k <= through; k = add(k, 7)) {
    const label = +k.slice(-2) <= 7 ? date(k, 'month').split(' ')[0] : ''
    rows.push(
      `<div><span>${label}</span>${Array.from({ length: 7 }, (_, i) => {
        const d = add(k, i),
          n = totals.get(d) || 0
        if (stepMode && d <= through && d >= days[0]?.date) {
          const x = byDate.get(d) || {},
            ratio = valid(x.steps) && x.goal ? x.steps / x.goal : null
          return `<button data-date="${d}" ${tip(date(d, 'full') + ' · ' + fmt(x.steps) + ' steps · Goal ' + fmt(x.goal))} class="step${ratio === null ? 0 : ratio >= 1 ? 3 : ratio >= 0.5 ? 2 : 1}"></button>`
        }
        return d > through || d < days[0]?.date
          ? '<i></i>'
          : `<button data-date="${d}" ${tip(date(d, 'full') + ' · ' + n + ' sessions')} class="heat${Math.min(3, n)}" tabindex="${n ? 0 : -1}"></button>`
      }).join('')}</div>`,
    )
  }
  return `<div class="scroll"><div class="cal"><div class="dow"><span></span><span>M</span><span></span><span>W</span><span></span><span>F</span><span></span><span>S</span></div>${rows.join('')}</div></div>`
}
function activities() {
  const all = sport === 'all' ? acts : acts.filter((a) => a.type === sport)
  const list = all.filter((x) => month === 'all' || x.date.startsWith(month))
  const choices = { all: 'All activities', ...Object.fromEntries(acts.map((a) => [a.type, typeInfo(a)[0]])) }
  const months = {
    all: 'All months',
    ...Object.fromEntries(acts.map((a) => [a.date.slice(0, 7), date(a.date, 'month')])),
  }
  return (
    mast('Activities', 'Walks, workouts and time outdoors', options('Activity type', choices, sport)) +
    `<section class="panel">${head('Activity calendar', '<span class="muted">Last 365 days</span>')}${calendar(recent(all, 365))}
    <div class="calfoot"><span>Select a day for steps and sessions</span><span>Sessions <i class="heat0"></i> 0 <i class="heat1"></i> 1 <i class="heat2"></i> 2 <i class="heat3"></i> 3+</span></div></section>
    <section class="panel below">${head('Activity log', options('Month', months, month))}
    <div class="totals">${metric('Sessions', list.length)}${metric('Distance', km(sum(list, 'metres'), 1), 'km')}${metric('Duration', hours(sum(list, 'seconds')))}${metric('Climbing', fmt(sum(list, 'ascentM')), 'm')}</div>
    ${table(list)}</section>`
  )
}
function recovery() {
  const d = recent(days, period),
    [name, , c, u] = healthKeys[wellness],
    validDays = d.filter((x) => valid(x[wellness]))
  const display = (k, v) => (k === 'sleepSec' ? hours(v) : fmt(v, k === 'vo2' ? 1 : 0))
  const hi = Math.max(1, ...validDays.map((x) => x[wellness]))
  const low = Math.min(hi, ...validDays.map((x) => x[wellness]))
  const floor = Math.max(0, Math.floor(low - (hi - low) * 0.35 - 1))
  const last = validDays.at(-1)
  const row = wellness === 'vo2' ? validDays : d
  return (
    mast('Recovery', range(add(through, 1 - period), through), periods()) +
    `<div class="grid healthcards">${Object.entries(healthKeys)
      .map(
        ([key, [label, sym, colour, unit]]) =>
          `<button data-health="${key}" aria-pressed="${wellness === key}" class="panel stat ${colour}"><div>${icon(sym)}${label}</div>
    <strong>${display(key, avg(d, key))} <small>${key === 'sleepSec' ? '' : unit}</small></strong><div class="statfoot"><span>Average · ${d.filter((x) => valid(x[key])).length} days</span>${spark(buckets(d, key))}</div></button>`,
      )
      .join('')}</div>
    <section class="panel below trend ${c}">${head(name + ' trend', last ? `<span class="muted">Latest · ${display(wellness, last[wellness])} ${wellness === 'sleepSec' ? '' : u} · ${date(last.date)}</span>` : '')}
    ${
      validDays.length
        ? `<div class="scroll"><div class="trendplot" style="min-width:${row.length * 9}px">${row
            .map((x, i) => {
              const v = x[wellness],
                show = i % Math.ceil(row.length / 7) === 0
              return `<button data-date="${x.date}" ${tip(date(x.date, 'full') + ' · ' + display(wellness, v) + (wellness === 'sleepSec' ? '' : ' ' + u) + (wellness === 'vo2' ? ' · ' + (x.vo2Sport || '') : ''))}>
      <i style="height:${valid(v) ? Math.max(1, (100 * (v - floor)) / (hi - floor)) : 0}%"></i><span>${show ? date(x.date) : ''}</span></button>`
            })
            .join(
              '',
            )}</div></div><div class="calfoot"><span>Scale ${display(wellness, floor)} – ${display(wellness, hi)} ${wellness === 'sleepSec' ? '' : u}</span><span>${wellness === 'vo2' ? 'Recorded estimates only' : 'Select a day for details'}</span></div>`
        : '<p class="blank">No recordings for this period.</p>'
    }</section>
    <div class="grid pair below"><section class="panel">${head('Sleep stages', '<span class="muted">Last 7 nights</span>')}
      <div class="stages">${recent(days, 7)
        .map(
          (x) =>
            `<button data-date="${x.date}"><span>${date(x.date)}</span><div class="split">${[
              ['lilac', x.deepSec],
              ['sky', (x.sleepSec || 0) - (x.deepSec || 0) - (x.remSec || 0)],
              ['teal', x.remSec],
            ]
              .map(
                ([colour, t]) =>
                  `<i class="${colour}" style="width:${(Math.max(0, t || 0) * 100) / Math.max(36000, ...recent(days, 7).map((y) => y.sleepSec || 0))}%"></i>`,
              )
              .join('')}</div>${hours(x.sleepSec)}</button>`,
        )
        .join('')}</div>
      <div class="legend"><span class="lilac"><i></i>Deep</span><span class="sky"><i></i>Other sleep</span><span class="teal"><i></i>REM</span></div></section>
      <section class="panel">${head('Latest readings', '<span class="muted">' + date(through) + '</span>')}${recoveryRows(days.at(-1) || {})}</section></div>`
  )
}
function modal(title, body) {
  const el = $('#dialog')
  el.innerHTML = `<div class="row"><h2 id="dialogTitle">${title}</h2><button data-close class="close" aria-label="Close">${icon('x', 22)}</button></div>${body}`
  if (!el.open) el.showModal()
  el.scrollTop = 0
  hideTip()
}
function session(a) {
  const run = isRun(a)
  modal(
    esc(typeInfo(a)[0]),
    `<p>${date(a.date, 'long')} · ${esc(a.time)}</p>
   <div class="metrics">${metric('Distance', km(a.metres), 'km')}${metric('Duration', duration(a.seconds))}
    ${a.ride ? metric('Average speed', fmt(cyclingSpeed(a), 1), 'km/h') : metric('Full-session pace', duration(pace(a.metres, a.seconds)), '/km')}${metric('Avg heart rate', fmt(a.avgHR), 'bpm')}
    ${metric('Climbing', fmt(a.ascentM), 'm')}${metric('Energy', fmt(a.kcal), 'kcal')}${a.ride ? rideExtras(a) : ''}</div>
    ${
      run
        ? `<h3>Run / walk breakdown</h3>${split(a)}
    <div class="metrics">${metric('Running only', km(a.runM), 'km')}${metric('Running pace', duration(pace(a.runM, a.runSec)), '/km')}
    ${metric('Running segments', fmt(a.runBouts))}${metric('Longest segment', fmt(a.longestRunM), 'm')}
    ${metric('Running cadence', fmt(a.runCadence), 'spm')}${metric('Walking', km(a.walkM), 'km')}</div>`
        : ''
    }
    ${heartZones(a)}
    <button class="secondary" data-date="${a.date}">View the day ${icon('arrow-right', 16)}</button>`,
  )
}
function dayDetail(d) {
  const x = byDate.get(d) || {}
  modal(
    date(d, 'long'),
    `<div class="metrics">${metric('Steps', fmt(x.steps))}${metric('Goal', fmt(x.goal))}
  ${metric('Daily distance', km(x.metres), 'km')}${metric('Active energy', fmt(x.activeKcal), 'kcal')}
  ${metric('Sleep score', fmt(x.sleepScore), '/100')}${metric('Body Battery range', fmt(x.batteryLow) + ' – ' + fmt(x.batteryHigh))}</div>
  ${recoveryRows(x)}<h3>Activities</h3>${table(acts.filter((a) => a.date === d))}`,
  )
}
const promptText =
  'Review my Garmin data. Compare weekly running time, running distance and pace, and the longest running segments. Separate running from the full run/walk sessions. Account for partial weeks and differences in workout structure. Summarise what changed with specific dates and figures, and flag what the data cannot tell us.'
function exportModal() {
  modal(
    'Export for GPT',
    `<p>Download a JSON file to attach to a chat. Nothing is uploaded automatically.</p>
   <div class="fields"><label>Include ${options('Export scope', { running: 'Running sessions only', cycling: 'Cycling sessions only', activities: 'All activities', all: 'Activities, steps and recovery' }, page === 'cycling' ? 'cycling' : 'running')}</label>
   <label>Period ${options('Export period', { 7: 'Last 7 days', 28: 'Last 28 days', 90: 'Last 90 days', 365: 'Last year' }, 90)}</label></div>
   <div id="preview"></div><p class="note">${icon('shield-check', 16)} Includes dates and heart rate. Excludes routes, coordinates, activity titles, time of day, account IDs and keys. Only share with a service you trust.</p>
   <h3>Suggested prompt</h3><textarea aria-label="Suggested prompt" readonly>${promptText}</textarea>
   <div class="actions"><button data-copy class="secondary">${icon('copy', 16)} Copy prompt</button><a id="download" download class="primary">${icon('download', 17)} Download JSON</a></div>`,
  )
  exportPreview()
}
function exportPreview() {
  const scope = $('[data-select="Export scope"]').value,
    n = Number($('[data-select="Export period"]').value)
  const count = recent(scope === 'running' ? runs : scope === 'cycling' ? rides : acts, n).length
  $('#dialog textarea').value =
    scope === 'cycling'
      ? 'Review my rides. Compare distance, duration, average speed, climbing and heart rate. Account for hills, stops and missing readings. Show specific dates and figures and distinguish individual results from trends.'
      : promptText
  html(
    '#preview',
    `<b>${count} sessions${scope === 'all' ? ' · ' + recent(days, n).length + ' daily summaries' : ''}</b><p>${range(add(through, 1 - n), through)}</p>`,
  )
  $('#download').href = '/api/export?days=' + n + '&scope=' + scope
}
let checkingSync = false,
  syncing = false,
  cooldownUntil = 0,
  noticeTimeout,
  countdownTimer
const sleepFor = (ms) => new Promise((done) => setTimeout(done, ms))
function notice(message, kind = 'info', hideAfter = 0) {
  const box = $('#syncNotice')
  clearTimeout(noticeTimeout)
  box.className = kind
  box.textContent = message
  box.hidden = false
  if (hideAfter) noticeTimeout = setTimeout(() => (box.hidden = true), hideAfter)
}
function paintSync() {
  const wait = Math.ceil((cooldownUntil - Date.now()) / 1000)
  document.querySelectorAll('[data-sync-now]').forEach((b) => {
    b.disabled = syncing || wait > 0
    const label = syncing ? 'Syncing…' : wait > 0 ? 'Wait ' + wait + 's' : 'Sync now'
    b.setAttribute('aria-label', label)
    b.title = label
    b.classList.toggle('active', syncing)
    b.querySelector('span').textContent = label
  })
  clearTimeout(countdownTimer)
  if (wait > 0 && !syncing) countdownTimer = setTimeout(paintSync, 1000)
}
const syncAction = () =>
  snapshot?.manualSync
    ? `<button class="secondary syncAction" data-sync-now>${icon('refresh-cw', 15)}<span>Sync now</span></button>`
    : ''
async function checkSync(start = false) {
  if (!snapshot?.manualSync || syncing) return
  if (!start && checkingSync) return
  let initiated = start
  if (!start) checkingSync = true
  if (start) {
    syncing = true
    if ($('#dialog').open) $('#dialog').close()
    paintSync()
    notice('Syncing with Garmin Connect…')
  }
  try {
    const call = async (post = false) => {
      const response = await fetch('/api/sync', {
        method: post ? 'POST' : 'GET',
        headers: post ? { 'X-Stride-Sync': '1' } : {},
        cache: 'no-store',
        signal: AbortSignal.timeout(12000),
      })
      if (!response.ok && response.status !== 429) throw Error('Sync service unavailable')
      const state = await response.json()
      cooldownUntil = Date.now() + 1000 * state.retryAfter
      if (response.status === 429) {
        notice('A sync was just requested. Try again in ' + state.retryAfter + ' seconds.', 'info', 7000)
        return null
      }
      return state
    }
    let status = await call(start)
    if (!status) return
    if (!start && (syncing || status.state !== 'running')) return
    syncing = true
    initiated = true
    const id = status.request,
      began = Date.now()
    paintSync()
    while (status.state === 'running' && status.request === id) {
      const elapsed = Math.floor((Date.now() - began) / 1000)
      if (elapsed > 1200) throw Error('Timed out')
      notice(
        elapsed > 30 ? `Waiting for Garmin Connect · ${duration(elapsed)}` : 'Syncing with Garmin Connect…',
      )
      await sleepFor(elapsed > 30 ? 4000 : 1500)
      status = await call()
    }
    if (status.state === 'failed') {
      notice('Garmin sync failed. Your saved data is unchanged. Try again shortly.', 'error', 15000)
      return
    }
    if (status.state !== 'complete' || status.request !== id) throw Error('Sync interrupted')
    const before = acts.length
    for (let retry = 0; retry < 15; retry++) {
      if (snapshot.updated >= status.updated) break
      await load(true)
      if (snapshot.updated < status.updated) await sleepFor(2000)
    }
    if (snapshot.updated < status.updated) throw Error('Refresh failed')
    const extra = acts.length - before
    notice(
      'Synced at ' +
        lastUpdated.slice(-5) +
        (extra > 0
          ? ' · ' + extra + (extra === 1 ? ' new activity' : ' new activities')
          : ' · Data up to date'),
      'success',
      7000,
    )
  } catch {
    if (initiated)
      notice('Could not confirm the sync. Check the last sync time and retry shortly.', 'error', 14000)
  } finally {
    if (!start) checkingSync = false
    if (initiated) syncing = false
    paintSync()
  }
}

function syncModal() {
  modal(
    'Garmin sync',
    `<p>${esc(snapshot.device || 'Garmin Connect')} · Garmin Connect Personal API</p>
   <div class="metrics">${metric('Days', fmt(days.length))}${metric('Activities', fmt(acts.length))}</div>
   <h3>Last successful sync</h3><p>${lastUpdated}</p><h3>Schedule</h3>
   <p>Daily at 08:15 UK time. The previous seven days are checked again to catch late uploads. Today’s totals may be incomplete.</p>
   <div class="actions">${syncAction()}<button data-refresh class="secondary">Reload saved data</button></div>`,
  )
  paintSync()
}
function render() {
  page =
    location.hash === '#cycling' || Object.hasOwn(tabs, location.hash.slice(1))
      ? location.hash.slice(1)
      : 'overview'
  document.title = 'Stride · ' + (page === 'cycling' ? 'Cycling' : tabs[page])
  html(
    '#nav',
    Object.entries(tabs)
      .map(
        ([id, label]) =>
          `<a href="#${id}" ${id === (page === 'cycling' ? 'overview' : page) ? 'aria-current="page"' : ''}>${label}</a>`,
      )
      .join(''),
  )
  const stale = Date.now() - Date.parse(snapshot.updated) > 36 * 3600000
  html(
    '#tools',
    `<button data-sync class="status ${stale ? 'late' : ''}"><i></i>${stale ? 'Sync overdue' : 'Synced ' + lastUpdated.slice(-5)}</button>
    ${syncAction()}<button data-export class="primary">${icon('download', 16)} Export<span> for GPT</span></button>`,
  )
  paintSync()
  html(
    '#main',
    (stale ? '<div class="warning">No new sync in 36 hours. Showing the last saved data.</div>' : '') +
      { overview, running, cycling, steps, activities, recovery }[page](),
  )
  $('#last').textContent = 'Last sync ' + lastUpdated + ' · UK time'
  hideTip()
  document.querySelectorAll('.scroll').forEach((s) => {
    s.scrollLeft = s.scrollWidth
  })
}
async function load(manual = false) {
  try {
    const res = await fetch('/api/data', { cache: 'no-store' })
    if (!res.ok) throw Error('Snapshot unavailable')
    const next = await res.json()
    if (next.updated === snapshot?.updated && !$('#tools .late')) return
    if (manual) stepBack = 0
    else if (!snapshot)
      stepBack = Number(
        new Date(next.updated).getUTCHours() < 15 && next.days.some((d) => d.date === add(next.through, -1)),
      )
    snapshot = next
    ;({ days, activities: acts, through } = snapshot)
    byDate = new Map(days.map((d) => [d.date, d]))
    runs = acts.filter(isRun)
    rides = acts.filter((a) => a.ride)
    compareA = Math.max(
      0,
      runs.findIndex((x, i) => i > 0 && x.date <= add(runs[0].date, -7)),
    )
    if (!compareA && runs.length > 1) compareA = 1
    compareB = 0
    lastUpdated = new Date(snapshot.updated).toLocaleString('en-GB', {
      timeZone: 'Europe/London',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
    render()
  } catch (e) {
    console.error(e.message)
    if (!snapshot)
      html(
        '#main',
        '<div class="panel loading">The first sync is not available yet. <button class="link" data-refresh>Try again</button></div>',
      )
    else html('#tools', '<button class="status late" data-refresh>Offline · retry</button>')
  }
}
function hideTip() {
  $('#tip').hidden = true
}
function showTip(el) {
  const target = el.closest('[data-tip]')
  if (!target || $('#dialog').open) return hideTip()
  const t = $('#tip'),
    r = target.getBoundingClientRect()
  t.textContent = target.dataset.tip
  t.hidden = false
  t.style.top = Math.max(6, r.top - t.offsetHeight - 6) + 'px'
  t.style.left =
    Math.min(innerWidth - t.offsetWidth - 6, Math.max(6, r.x + r.width / 2 - t.offsetWidth / 2)) + 'px'
}
$('#dialog').addEventListener('close', () => {
  if (!$('#dialog').open) $('#dialog').replaceChildren()
})
document.addEventListener('pointerover', (e) => showTip(e.target))
document.addEventListener('focusin', (e) => showTip(e.target))
document.addEventListener('focusout', hideTip)
window.addEventListener('scroll', hideTip, true)
document.addEventListener('click', async (e) => {
  if (e.target === $('#dialog')) {
    const r = e.target.getBoundingClientRect()
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
      e.target.close()
  }
  const b = e.target.closest('button')
  if (!b) return
  const d = b.dataset
  if ('close' in d) return $('#dialog').close()
  if ('syncNow' in d) return checkSync(true)
  if ('sync' in d) return syncModal()
  if ('refresh' in d) return location.reload()
  if ('export' in d) return exportModal()
  if ('copy' in d) {
    const t = $('textarea')
    t.select()
    try {
      if (navigator.clipboard) await navigator.clipboard.writeText(t.value)
      else if (!document.execCommand('copy')) throw Error()
      b.textContent = 'Copied'
    } catch {
      b.textContent = 'Select and copy'
    }
    return
  }
  if ('week' in d) {
    const wk = runs.filter((a) => a.date >= d.week && a.date < add(d.week, 7))
    const splits = wk.filter((a) => a.runM && a.runSec)
    const m = sum(splits, 'runM'),
      t = sum(splits, 'runSec')
    const summary = wk.length
      ? `<div class="metrics">${metric('Full session distance', km(sum(wk, 'metres')), 'km')}${metric('Running distance', m ? km(m) : '–', 'km')}${metric('Running time', t ? duration(t) : '–')}${metric('Running pace', duration(pace(m, t)), '/km')}</div>`
      : ''
    return modal('Week of ' + date(d.week, 'full'), summary + table(wk, true))
  }
  if ('activity' in d) return session(acts[+d.activity])
  if ('date' in d) return dayDetail(d.date)
  if ('ridespan' in d) ridePeriod = +d.ridespan
  if ('period' in d) period = +d.period
  if ('step' in d) stepBack = +d.step
  if ('health' in d) wellness = d.health
  render()
  const k = Object.keys(d)[0]
  if (k) document.querySelector(`[data-${k}="${d[k]}"]`)?.focus({ preventScroll: true })
})
document.addEventListener('change', (e) => {
  const name = e.target.dataset.select,
    v = e.target.value
  if (!name) return
  if (name.startsWith('Export')) return exportPreview()
  if (name === 'Chart metric') runMode = v
  if (name === 'Training window') runWeeks = +v
  if (name === 'Activity type') sport = v
  if (name === 'Month') month = v
  if (name === 'Earlier selection') compareA = +v
  if (name === 'Later selection') compareB = +v
  render()
  document.querySelector(`[data-select="${name}"]`)?.focus({ preventScroll: true })
})
window.addEventListener('hashchange', () => {
  if (snapshot) render()
  window.scrollTo(0, 0)
})
load().then(() => checkSync())
setInterval(
  () => {
    if (!document.hidden && !$('#dialog').open && !syncing) load().then(() => checkSync())
  },
  15 * 60 * 1000,
)
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && !$('#dialog').open && !syncing) load().then(() => checkSync())
})
