import {coerceNumericValue} from '@/utils/number.js'

const day = new Intl.DateTimeFormat('fr-FR', {timeZone: 'UTC'})
const paris = new Intl.DateTimeFormat('fr-FR', {timeZone: 'Europe/Paris', dateStyle: 'short', timeStyle: 'medium'})
const reunionDay = new Intl.DateTimeFormat('fr-FR', {timeZone: 'Indian/Reunion'})
const reunion = new Intl.DateTimeFormat('fr-FR', {timeZone: 'Indian/Reunion', dateStyle: 'short', timeStyle: 'medium'})
const ticks = new Intl.NumberFormat('fr-FR', {maximumFractionDigits: 6})

// Sur Firefox et WebKit, la largeur automatique peut tronquer les graduations
// dès que l'axe porte une unité. Réserver la place du signe et des décimales
// même si les deux bornes sont entières (ex. 0 à 1 par pas de 0,2).
export function measurementAxis(min, max, unit) {
  const span = max - min
  const decimals = span > 0 ? Math.min(6, Math.max(0, Math.ceil(Math.log10(10 / span)))) : 0
  const magnitude = Math.max(Math.abs(min), Math.abs(max))
  const digits = ticks.format(Math.ceil(magnitude)).length + (min < 0 ? 1 : 0)
  const characters = Math.max(4, digits + (decimals ? decimals + 1 : 0))
  return {
    width: (unit ? 36 : 14) + characters * 8,
    tickLabelStyle: {fontSize: 12, fontVariantNumeric: 'tabular-nums'},
    label: unit || undefined,
    valueFormatter: value => ticks.format(value)
  }
}

export function formatFileDate(value) {
  const instant = value && new Date(value)
  if (!instant || !Number.isFinite(instant.getTime())) return '—'
  // Les dates calendaires des fichiers classiques sont stockées à minuit UTC.
  return instant.getTime() % 86_400_000 === 0 ? day.format(instant) : paris.format(instant)
}

export function nativePeriodLabel(row) {
  if (!row) return 'Aucune mesure'
  const start = Date.parse(row.periodStart)
  const end = Date.parse(row.periodEnd)
  if (!(end > start)) return reunion.format(start)
  // Les volumes journaliers et mensuels se terminent à minuit le lendemain.
  if (reunionDay.format(start - 1) !== reunionDay.format(start) && reunionDay.format(end - 1) !== reunionDay.format(end)) {
    const from = reunionDay.format(start)
    const to = reunionDay.format(end - 1)
    return from === to ? from : from + ' – ' + to
  }
  return reunion.formatRange(start, end) + ' (fin exclue)'
}

// Une colonne par volume, au milieu de sa période réelle. Un trou n'est
// jamais remplacé par un zéro. Les bornes d'affichage restent celles du fichier.
export function volumeTimeline(rows) {
  const periods = []
  let start = Infinity
  let end = -Infinity
  let minimum = 0
  let maximum = 0
  for (const row of rows) {
    const volume = coerceNumericValue(row.value)
    const from = Date.parse(row.periodStart)
    if (volume === null || !Number.isFinite(from)) continue
    const until = Date.parse(row.periodEnd)
    const to = until > from ? until : from
    start = Math.min(start, from)
    end = Math.max(end, to)
    minimum = Math.min(minimum, volume)
    maximum = Math.max(maximum, volume)
    periods.push({row, volume, middle: (from + to) / 2})
  }
  periods.sort((a, b) => a.middle - b.middle)
  // Plusieurs mesures peuvent avoir le même centre, notamment en cas de
  // chevauchement. Les dessiner côte à côte sans les additionner.
  for (let first = 0; first < periods.length;) {
    let next = first + 1
    while (next < periods.length && periods[next].middle === periods[first].middle) next++
    const middle = periods[first].middle
    const spacing = Math.min(
      middle - (periods[first - 1]?.middle ?? -Infinity),
      (periods[next]?.middle ?? Infinity) - middle
    )
    for (let i = first; i < next; i++) {
      Object.assign(periods[i], {spacing, index: i - first, count: next - first})
    }
    first = next
  }
  return {periods, start, end, minimum, maximum}
}

export function fileChartPoints(rows) {
  const points = []
  for (const row of rows) {
    const date = new Date(row.periodStart ?? row.periodEnd ?? NaN)
    if (!Number.isFinite(date.getTime())) continue
    const previous = points.at(-1)
    // Seule une rupture de segment indique un trou. L’API peut aussi
    // avoir échantillonné les mesures entre deux dates d’un même segment.
    if (previous && row.segment !== previous.row.segment) {
      points.push({date: new Date((previous.date.getTime() + date.getTime()) / 2), value: null})
    }
    points.push({date, value: coerceNumericValue(row.value), row})
  }
  return points
}
