const dateKey = date => [
  date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')
].join('-')

export function getYearDates(year) {
  const dates = []
  if (!Number.isInteger(year) || year < 1000 || year > 9999) return dates
  // Calendar dates also work across leap years and daylight-saving changes.
  for (let day = 1; ; day++) {
    const date = new Date(year, 0, day, 12)
    dates.push(date)
    if (date.getFullYear() !== year) break
  }
  return dates
}

export function getOriginChartWindow(origins, byOrigin, dates, range) {
  const [from, to] = range
  const selectedDates = dates.slice(from, to)
  const start = dateKey(selectedDates[0])
  const end = dateKey(selectedDates.at(-1))
  const sources = new Map(byOrigin.map(series => [series.code, series]))
  const shortPeriod = selectedDates.length <= 31
  const daily = shortPeriod && origins.length > 0 && origins.every(({code}) => {
    const source = sources.get(code)
    return source?.days?.some(({date}) => date >= start && date <= end)
      && !source.coarsePeriods.some(period => period.start <= end && period.end >= start)
  })
  const periods = daily ? selectedDates : dates.filter(date => {
    const month = dateKey(date).slice(0, 7)
    return date.getDate() === 1 && month >= start.slice(0, 7) && month <= end.slice(0, 7)
  })
  const series = origins.map(({code, label, color}) => {
    const source = sources.get(code)
    const values = new Map((source?.[daily ? 'days' : 'months'] ?? []).map(item => [item.date, item.volume]))
    const readings = periods.map(date => values.get(dateKey(date)) ?? null)
    return {
      id: code, label, color, axis: 'left', precision: 3, minimumFractionDigits: 0,
      data: periods.map((date, index) => ({
        x: date, y: readings[index],
        // A line segment with a single reading has no stroke, including at zero.
        showMark: readings[index] != null && readings[index - 1] == null && readings[index + 1] == null
      }))
    }
  })
  return {series, periods, daily, monthlyFallback: shortPeriod && !daily}
}
