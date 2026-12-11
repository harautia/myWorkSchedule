import { TZDate } from '@date-fns/tz'
import { fi } from 'date-fns/locale'
import {
  addDays,
  addMinutes,
  addMonths,
  addWeeks,
  differenceInMinutes,
  format,
  isSameDay,
  isSameMonth,
  set,
  startOfDay,
  startOfMonth,
  startOfWeek,
  subMinutes
} from 'date-fns'

// The bar whose schedule is shown. Every function here works in the bar's
// timezone and with its opening hours, wherever the user happens to be.
// setBarSettings() is called when the bar's settings have loaded.
const localTimezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone

let bar = { timezone: localTimezone(), opensAt: '10:00', closesAt: '04:00', locale: 'en' }

export const setBarSettings = ({ timezone, opensAt, closesAt, locale = 'en' }) => {
  bar = { timezone, opensAt, closesAt, locale }
}

// Weekday and month names in the bar's language (date-fns defaults to English).
const DATE_LOCALES = { fi }
const withLocale = () => ({ locale: DATE_LOCALES[bar.locale] })

// Finnish calendars use two-letter weekdays (ma, ti); date-fns's 'EEE' would
// give 'maan.'. English keeps 'Mon'.
const localPattern = (pattern) =>
  bar.locale === 'fi' ? pattern.replace(/(^|[^E])EEE(?!E)/g, '$1EEEEEE') : pattern

const MINUTES_PER_DAY = 24 * 60
const toMinutes = (time) => {
  const [hours, minutes] = time.split(':').map(Number)
  return hours * 60 + minutes
}

// A bar day runs from opening to closing, which may be after midnight:
// 10:00-04:00 is minutes 600-1680 of the day the bar opened.
const opensMinutes = () => toMinutes(bar.opensAt)
const closesMinutes = () => {
  const closes = toMinutes(bar.closesAt)
  return closes <= opensMinutes() ? closes + MINUTES_PER_DAY : closes
}
// The schedule day: shifts may start up to an hour before opening (setting up)
// and end up to an hour after closing (closing down). A bar open 10:00-04:00
// schedules 09:00-05:00. The margins shrink so the schedule day fits in 24 h,
// and it never starts before the opening day's midnight.
const SCHEDULE_MARGIN_MINUTES = 60
const marginMinutes = () =>
  Math.min(SCHEDULE_MARGIN_MINUTES, Math.floor((MINUTES_PER_DAY - (closesMinutes() - opensMinutes())) / 2))
const scheduleStartMinutes = () => opensMinutes() - Math.min(marginMinutes(), opensMinutes())
const scheduleEndMinutes = () => closesMinutes() + marginMinutes()

// Minutes from the schedule day's start to its end.
export const scheduleMinutes = () => scheduleEndMinutes() - scheduleStartMinutes()

// Minutes from the opening day's midnight for 'HH:mm' on a bar day: when the
// schedule day runs past midnight, times before its start are after midnight
// (02:00 = 1560).
const barDayMinutes = (time) => {
  const minutes = toMinutes(time)
  return scheduleEndMinutes() > MINUTES_PER_DAY && minutes < scheduleStartMinutes()
    ? minutes + MINUTES_PER_DAY
    : minutes
}

// A shift starts before closing, so it belongs to the bar day it starts on
// (also in the backend), and ends within the schedule day.
const lastStartMinutes = () => closesMinutes() - SNAP_MINUTES

// Whether 'HH:mm'-'HH:mm' fits the schedule day: start from an hour before
// opening until closing, end by an hour after closing.
export const isWithinSchedule = (start, end) => {
  const startMinutes = barDayMinutes(start)
  const endMinutes = barDayMinutes(end)
  return startMinutes >= scheduleStartMinutes() && startMinutes <= lastStartMinutes() &&
    endMinutes > scheduleStartMinutes() && endMinutes <= scheduleEndMinutes()
}

const pad = (number) => String(number).padStart(2, '0')
const timesBetween = (from, to, step) => {
  const times = []
  for (let minutes = Math.ceil(from / step) * step; minutes <= to; minutes += step) {
    const ofDay = minutes % MINUTES_PER_DAY
    times.push(`${pad(Math.floor(ofDay / 60))}:${pad(ofDay % 60)}`)
  }
  return times
}

// 'HH:mm' choices for a shift's start and end, in bar-day order
// (09:00 … 23:45, 00:00 … 03:45 and 09:15 … 05:00 for a 10:00-04:00 bar).
export const shiftStartTimes = (step = SNAP_MINUTES) => timesBetween(scheduleStartMinutes(), lastStartMinutes(), step)
export const shiftEndTimes = (step = SNAP_MINUTES) =>
  timesBetween(scheduleStartMinutes() + step, scheduleEndMinutes(), step)

// Minutes from the schedule day's start of the latest start a shift may have.
export const latestStartMinutes = () => lastStartMinutes() - scheduleStartMinutes()

// The same moment in the bar's timezone. Accepts a Date, an ISO string or a timestamp.
export const inBarTime = (date) => new TZDate(new Date(date).getTime(), bar.timezone)

export const barNow = () => inBarTime(Date.now())

// A moment as a UTC ISO string for the API ('…Z'). A bar time's own
// toISOString() would carry the bar's offset instead (e.g. '…-04:00').
export const toApiTime = (date) => new Date(new Date(date).getTime()).toISOString()

// Midnight starting the calendar day 'yyyy-MM-dd', in the bar's timezone.
export const fromDayKey = (key) => {
  const [year, month, day] = key.split('-').map(Number)
  return new TZDate(year, month - 1, day, bar.timezone)
}

// The wall-clock time `minutes` after midnight of `day` (may be the next day).
// Set directly, so a day when the clocks change still opens at the right time.
const atMinutes = (day, minutes) => {
  const date = minutes >= MINUTES_PER_DAY ? addDays(day, 1) : day
  const inDay = minutes % MINUTES_PER_DAY
  return set(date, { hours: Math.floor(inDay / 60), minutes: inDay % 60, seconds: 0, milliseconds: 0 })
}

const WEEK_OPTIONS = { weekStartsOn: 1 } // Monday

export { addDays, isSameDay, isSameMonth }

export const weekStart = (date) => startOfWeek(inBarTime(date), WEEK_OPTIONS)

export const weekDays = (date) => {
  const start = weekStart(date)
  return Array.from({ length: 7 }, (_, i) => addDays(start, i))
}

// 6 full weeks covering the month, starting on the Monday on/before the 1st.
export const monthGrid = (date) => {
  const start = weekStart(startOfMonth(inBarTime(date)))
  return Array.from({ length: 42 }, (_, i) => addDays(start, i))
}

// The "My shifts" list shows this many weeks at a time.
export const AGENDA_WEEKS = 4

// The weeks (their Mondays) of the "My shifts" list starting from date's week.
export const agendaWeeks = (date) =>
  Array.from({ length: AGENDA_WEEKS }, (_, i) => addWeeks(weekStart(date), i))

// Views: 'mine' (My shifts list), 'week', 'month'.
export const visibleRange = (view, date) => {
  if (view === 'mine') return { from: weekStart(date), to: addWeeks(weekStart(date), AGENDA_WEEKS) }
  const days = view === 'week' ? weekDays(date) : monthGrid(date)
  return { from: days[0], to: addDays(days[days.length - 1], 1) }
}

export const shiftDate = (view, date, amount) => {
  if (view === 'mine') return addWeeks(date, amount * AGENDA_WEEKS)
  return view === 'week' ? addWeeks(date, amount) : addMonths(date, amount)
}

// The bar day a moment belongs to. When the bar closes after midnight, a
// shift starting at 01:00 still belongs to the previous evening's bar day.
export const barDay = (date) =>
  startOfDay(subMinutes(inBarTime(date), Math.max(closesMinutes() - MINUTES_PER_DAY, 0)))

// Start of a bar day's schedule day (an hour before opening).
export const scheduleDayStart = (day) => atMinutes(startOfDay(inBarTime(day)), scheduleStartMinutes())

// Hours from the schedule day's start, clamped to the schedule day.
export const hoursFromScheduleStart = (day, date) => {
  const hours = differenceInMinutes(date, scheduleDayStart(day)) / 60
  return Math.min(Math.max(hours, 0), scheduleMinutes() / 60)
}

// The moment 'HH:mm' happens on a bar day. When the schedule day runs past
// midnight, times before its start are on the next calendar day
// (02:00 on Monday = Tuesday 02:00).
export const timeOnBarDay = (day, time) => {
  return atMinutes(startOfDay(inBarTime(day)), barDayMinutes(time))
}

// Times always use the 24-hour clock with minutes: 09:00, 18:30.
const TIME_PATTERN = 'HH:mm'

// Any date in the bar's timezone and language, e.g. formatDate(day, 'EEE d.M.').
export const formatDate = (date, pattern) => format(inBarTime(date), localPattern(pattern), withLocale())

// Short weekday names in the bar's language, Monday first: Mon … Sun / ma … su.
export const weekdayNames = () => weekDays(barNow()).map((day) => formatDate(day, 'EEE'))

// Value for an <input type="time">, which takes 24-hour 'HH:mm'.
export const toTimeInput = (date) => format(inBarTime(date), 'HH:mm')

export const formatTime = (date) => format(inBarTime(date), TIME_PATTERN, withLocale())
export const formatDateTime = (date) => format(inBarTime(date), `d.M. ${TIME_PATTERN}`, withLocale())
export const formatDayHeader = (date) => formatDate(date, 'EEE d.M.')

// Labels for the hour rows of the week view: one per hour of the schedule day.
export const scheduleHourLabels = () => {
  const day = startOfDay(barNow())
  return Array.from({ length: Math.ceil(scheduleMinutes() / 60) }, (_, i) =>
    format(atMinutes(day, (scheduleStartMinutes() + i * 60) % MINUTES_PER_DAY), TIME_PATTERN, withLocale())
  )
}

// Where the bar is open within the schedule day, in hours from its start, so
// the week view can shade the hour before opening and after closing.
export const openHoursInSchedule = () => ({
  from: (opensMinutes() - scheduleStartMinutes()) / 60,
  to: (closesMinutes() - scheduleStartMinutes()) / 60
})

export const formatRangeLabel = (view, date) => {
  if (view === 'month') return format(date, 'MMMM yyyy', withLocale())
  const { from, to } = visibleRange(view, date)
  return `${format(from, 'd.M.', withLocale())} – ${format(addDays(to, -1), 'd.M.yyyy', withLocale())}`
}

export const SNAP_MINUTES = 15
const MIN_SHIFT_MINUTES = 30

const clamp = (value, min, max) => Math.min(Math.max(value, min), max)

export const snapMinutes = (minutes) => Math.round(minutes / SNAP_MINUTES) * SNAP_MINUTES

// New { start, end } for a shift being dragged. 'move' shifts it by days and
// minutes keeping its length; 'resize' moves only the end. The result always
// stays inside the given days and the schedule day, and starts before closing.
export const adjustShift = (shift, { mode, dayDelta = 0, minutesDelta, days }) => {
  const day = barDay(shift.start)
  const startMin = hoursFromScheduleStart(day, shift.start) * 60
  const endMin = hoursFromScheduleStart(day, shift.end) * 60

  if (mode === 'resize') {
    const newEnd = clamp(endMin + minutesDelta, startMin + MIN_SHIFT_MINUTES, scheduleMinutes())
    return { start: shift.start, end: addMinutes(scheduleDayStart(day), newEnd) }
  }

  const index = days.findIndex((d) => isSameDay(d, day))
  const targetDay = days[clamp(index + dayDelta, 0, days.length - 1)]
  const duration = endMin - startMin
  const newStart = clamp(startMin + minutesDelta, 0, Math.min(scheduleMinutes() - duration, latestStartMinutes()))
  const base = scheduleDayStart(targetDay)
  return { start: addMinutes(base, newStart), end: addMinutes(base, newStart + duration) }
}
