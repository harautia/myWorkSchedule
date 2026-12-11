// A 24-hour time ('HH:mm') picked from a list in 15-minute steps. Used instead
// of <input type="time">, whose picker works differently in each browser (Opera
// showed no clock button and wouldn't take a time). A value off the steps,
// such as '10:05', is still offered so it isn't lost.
const STEP_MINUTES = 15

const pad = (number) => String(number).padStart(2, '0')

const TIME_OPTIONS = Array.from({ length: (24 * 60) / STEP_MINUTES }, (_, index) => {
  const minutes = index * STEP_MINUTES
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`
})

// onChange gets the change event, like an <input>. times limits the list, e.g.
// to the bar's opening hours in bar-day order; a value outside it comes first.
const TimeSelect = ({ value, onChange, times, ...props }) => {
  const current = (value ?? '').slice(0, 5)
  const list = times ?? TIME_OPTIONS
  const options = !current || list.includes(current)
    ? list
    : times ? [current, ...list] : [...list, current].sort()
  return (
    <select value={current} onChange={onChange} {...props}>
      {!current && <option value="" disabled>--:--</option>}
      {options.map((time) => (
        <option key={time} value={time}>{time}</option>
      ))}
    </select>
  )
}

export default TimeSelect
