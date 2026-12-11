import { afterEach, describe, expect, test } from 'vitest'
import { dayKey } from './lanes'
import {
  adjustShift,
  barDay,
  scheduleDayStart,
  shiftEndTimes,
  shiftStartTimes,
  isWithinSchedule,
  formatTime,
  fromDayKey,
  scheduleHourLabels,
  scheduleMinutes,
  setBarSettings,
  hoursFromScheduleStart,
  monthGrid,
  snapMinutes,
  timeOnBarDay,
  weekDays
} from './dates'

const at = (day, hour) => new Date(2026, 8, day, hour)

describe('weekDays', () => {
  test('starts on Monday', () => {
    const days = weekDays(new Date(2026, 8, 24)) // Thursday
    expect(days).toHaveLength(7)
    expect(days[0]).toEqual(new Date(2026, 8, 21))
    expect(days[6]).toEqual(new Date(2026, 8, 27))
  })
})

describe('monthGrid', () => {
  test('covers 6 weeks from the Monday on/before the 1st', () => {
    const days = monthGrid(new Date(2026, 8, 15)) // Sept 1st 2026 is a Tuesday
    expect(days).toHaveLength(42)
    expect(days[0]).toEqual(new Date(2026, 7, 31))
  })
})

describe('barDay', () => {
  test('shift after midnight belongs to the previous evening', () => {
    expect(barDay(at(25, 1))).toEqual(new Date(2026, 8, 24))
    expect(barDay(at(25, 18))).toEqual(new Date(2026, 8, 25))
  })
})

describe('hoursFromScheduleStart', () => {
  const day = new Date(2026, 8, 24)
  test('measures from 09:00, an hour before opening, and continues past midnight', () => {
    expect(hoursFromScheduleStart(day, at(24, 16))).toBe(7)
    expect(hoursFromScheduleStart(day, at(25, 2))).toBe(17)
  })
  test('clamps to the schedule day, an hour either side of the opening hours', () => {
    expect(hoursFromScheduleStart(day, at(24, 8))).toBe(0)
    expect(hoursFromScheduleStart(day, at(25, 6))).toBe(20)
  })
})

describe('snapMinutes', () => {
  test('rounds to 15 minutes', () => {
    expect(snapMinutes(7)).toBe(0)
    expect(snapMinutes(8)).toBe(15)
    expect(snapMinutes(-50)).toBe(-45)
  })
})

describe('adjustShift', () => {
  const days = weekDays(new Date(2026, 8, 24)) // Mon 21.9. – Sun 27.9.
  const shift = { start: at(23, 16), end: at(24, 0) } // Wed 16–00

  test('moves by minutes and days keeping the length', () => {
    const result = adjustShift(shift, { mode: 'move', dayDelta: 1, minutesDelta: 90, days })
    expect(result).toEqual({ start: new Date(2026, 8, 24, 17, 30), end: new Date(2026, 8, 25, 1, 30) })
  })

  test('keeps a moved shift inside the schedule day and the week', () => {
    // Up to an hour after closing (05:00) and from an hour before opening (09:00).
    const late = adjustShift(shift, { mode: 'move', dayDelta: 10, minutesDelta: 600, days })
    expect(late).toEqual({ start: at(27, 21), end: at(28, 5) })
    const early = adjustShift(shift, { mode: 'move', dayDelta: 0, minutesDelta: -600, days })
    expect(early).toEqual({ start: at(23, 9), end: at(23, 17) })
  })

  test('a moved short shift still starts before closing', () => {
    const short = { start: at(23, 20), end: at(23, 21) }
    expect(adjustShift(short, { mode: 'move', minutesDelta: 600, days }).start).toEqual(new Date(2026, 8, 24, 3, 45))
  })

  test('resize changes only the end, with a 30 min minimum and an hour after closing as maximum', () => {
    expect(adjustShift(shift, { mode: 'resize', minutesDelta: 120, days }))
      .toEqual({ start: shift.start, end: at(24, 2) })
    expect(adjustShift(shift, { mode: 'resize', minutesDelta: -1000, days }).end)
      .toEqual(new Date(2026, 8, 23, 16, 30))
    expect(adjustShift(shift, { mode: 'resize', minutesDelta: 1000, days }).end).toEqual(at(24, 5))
  })
})

describe('timeOnBarDay', () => {
  test('evening times are on the bar day itself', () => {
    expect(timeOnBarDay(new Date(2026, 8, 25), '20:30')).toEqual(new Date(2026, 8, 25, 20, 30))
  })

  test('times after midnight are on the next calendar day', () => {
    expect(timeOnBarDay(new Date(2026, 8, 25), '02:00')).toEqual(new Date(2026, 8, 26, 2))
    expect(timeOnBarDay(new Date(2026, 8, 30), '00:15')).toEqual(new Date(2026, 9, 1, 0, 15))
  })
})

describe('bar settings', () => {
  const HELSINKI = { timezone: 'Europe/Helsinki', opensAt: '10:00', closesAt: '04:00' }
  afterEach(() => setBarSettings(HELSINKI))

  test('times are shown in the bar\'s timezone, not the computer\'s', () => {
    // The tests run in Helsinki time; this bar is in New York.
    setBarSettings({ ...HELSINKI, timezone: 'America/New_York' })
    const start = '2026-09-25T22:00:00Z' // 18:00 in New York, 01:00 in Helsinki

    expect(formatTime(start)).toBe('18:00')
    expect(dayKey(barDay(start))).toBe('2026-09-25')
    // The same moment (toISOString of a bar time has the bar's offset: 18:00-04:00).
    expect(timeOnBarDay(fromDayKey('2026-09-25'), '18:00').getTime()).toBe(Date.parse(start))
  })

  test('the bar day follows the opening hours', () => {
    setBarSettings({ ...HELSINKI, opensAt: '16:00', closesAt: '02:30' })
    const friday = fromDayKey('2026-09-25')

    expect(scheduleMinutes()).toBe(750) // 15:00-03:30, an hour either side
    expect(scheduleDayStart(friday)).toEqual(new Date(2026, 8, 25, 15))
    // 02:00 on Saturday is still Friday's bar day; 03:00 is Saturday's.
    expect(dayKey(barDay(new Date(2026, 8, 26, 2)))).toBe('2026-09-25')
    expect(dayKey(barDay(new Date(2026, 8, 26, 3)))).toBe('2026-09-26')
    expect(scheduleHourLabels()).toEqual(['15:00', '16:00', '17:00', '18:00', '19:00', '20:00', '21:00', '22:00', '23:00', '00:00', '01:00', '02:00', '03:00'])
  })

  test('shifts may start an hour before opening and end an hour after closing', () => {
    setBarSettings({ ...HELSINKI, opensAt: '16:00', closesAt: '02:30' })
    const starts = shiftStartTimes()
    const ends = shiftEndTimes()

    // In bar-day order: the evening first, then after midnight. A shift starts
    // before closing, so it stays on the bar day it starts on.
    expect(starts[0]).toBe('15:00')
    expect(starts.at(-1)).toBe('02:15')
    expect(starts.indexOf('00:00')).toBeGreaterThan(starts.indexOf('23:45'))
    expect(starts).not.toContain('14:45')
    expect(ends[0]).toBe('15:15')
    expect(ends.at(-1)).toBe('03:30')

    expect(isWithinSchedule('15:00', '16:00')).toBe(true) // setting up
    expect(isWithinSchedule('20:00', '03:30')).toBe(true) // closing down
    expect(isWithinSchedule('14:45', '20:00')).toBe(false)
    expect(isWithinSchedule('20:00', '03:45')).toBe(false)
    expect(isWithinSchedule('02:45', '03:30')).toBe(false) // starts after closing

    setBarSettings({ ...HELSINKI, opensAt: '08:00', closesAt: '22:00' })
    expect(isWithinSchedule('07:00', '23:00')).toBe(true)
    expect(isWithinSchedule('06:45', '12:00')).toBe(false)
    expect(isWithinSchedule('12:00', '23:15')).toBe(false)
  })

  test('the hour after closing may run past midnight', () => {
    setBarSettings({ ...HELSINKI, opensAt: '12:00', closesAt: '23:30' })
    expect(shiftEndTimes().at(-1)).toBe('00:30')
    expect(timeOnBarDay(fromDayKey('2026-09-25'), '00:30')).toEqual(new Date(2026, 8, 26, 0, 30))
    expect(isWithinSchedule('18:00', '00:30')).toBe(true)
  })

  test('a bar that closes before midnight has no after-midnight times', () => {
    setBarSettings({ ...HELSINKI, opensAt: '08:00', closesAt: '22:00' })
    const friday = fromDayKey('2026-09-25')

    expect(timeOnBarDay(friday, '07:00')).toEqual(new Date(2026, 8, 25, 7))
    expect(dayKey(barDay(new Date(2026, 8, 25, 1)))).toBe('2026-09-25')
  })

  test('times use the 24-hour clock', () => {
    setBarSettings(HELSINKI)
    expect(formatTime(new Date(2026, 8, 25, 18, 30))).toBe('18:30')
    expect(formatTime(new Date(2026, 8, 25, 9))).toBe('09:00')
    expect(scheduleHourLabels()[0]).toBe('09:00')
  })

  test('the schedule day starts right on the day the clocks change', () => {
    // Summer time ends in Finland on Sunday 25 October 2026 at 04:00.
    expect(scheduleDayStart(fromDayKey('2026-10-25'))).toEqual(new Date(2026, 9, 25, 9))
  })
})
