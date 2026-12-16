import moment from 'moment'

const monthName = new Intl.DateTimeFormat('fr-FR', {month: 'long', timeZone: 'UTC'})
const weekDate = new Intl.DateTimeFormat('fr-FR', {day: 'numeric', month: 'short', timeZone: 'UTC'})

export function currentMissingPointsPeriod(type, now = new Date()) {
  return moment.utc(now).format(type === 'week' ? 'GGGG-[W]WW' : 'YYYY-MM')
}

export function missingPointsPeriodOptions(type, year, latestPeriod) {
  const latestYear = Number(latestPeriod.slice(0, 4))
  if (!Number.isInteger(year) || year < 1 || year > latestYear) return []
  // 28 December always belongs to the last ISO week of its year.
  const count = year === latestYear ? Number(latestPeriod.slice(-2)) : type === 'week' ? moment.utc([year, 11, 28]).isoWeek() : 12
  return Array.from({length: count}, (_, index) => {
    const number = index + 1
    const value = String(number).padStart(2, '0')
    if (type !== 'week') {
      const month = monthName.format(moment.utc([year, index, 1]).toDate())
      return {value, label: month[0].toUpperCase() + month.slice(1)}
    }
    const monday = moment.utc([year, 0, 4]).startOf('isoWeek').add(index, 'weeks')
    const sunday = monday.clone().add(6, 'days')
    return {value, label: `Semaine ${number} (${weekDate.format(monday.toDate())} – ${weekDate.format(sunday.toDate())})`}
  })
}
