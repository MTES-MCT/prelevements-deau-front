import {isIndexMetricType, isVolumeMetricType} from './declaration-index-readings.js'
import {formatNativeDate} from './native-declaration.js'
import {POINT_FLOW_TYPES} from './point-flow-types.js'
import {coerceNumericValue} from '../utils/number.js'

export function excludedSeriesExplanation(chunk) {
  switch (chunk.instructionComment) {
    case 'AUTO_REPLACED_BY_INGEST':
    case 'AUTO_REPLACED_BY_CONNECTOR_INGEST':
      return 'Un nouvel import a remplacé cette série. Seules les nouvelles mesures sont prises en compte dans les calculs du point.'
    case 'AUTO_REPLACED_BY_QUICK_DECLARATION':
      return 'Une saisie rapide a remplacé cette série. Seules les nouvelles mesures sont prises en compte dans les calculs du point.'
    default:
      if (chunk.parsingInfo?.issues?.some(issue => issue.code === 'OVERLAPPING_SERIES')) {
        return 'Cette série recouvre des mesures déjà enregistrées. Elle est exclue des calculs du point pour éviter de les compter deux fois.'
      }

      return 'Vous pouvez consulter ces mesures ici. Elles sont exclues des calculs du point.'
  }
}

// Certains classeurs de suivi proposent « autre » et précisent l'unité
// dans le commentaire. Ne jamais afficher un commentaire libre comme unité.
export function measurementUnit({parameter, unit, commentaire} = {}) {
  const symbol = typeof unit === 'string' ? unit.trim() : ''
  if (parameter === 'pH') return ''
  if (!symbol || symbol.toLowerCase() === 'autre') {
    const hint = typeof commentaire === 'string' ? commentaire.trim().toUpperCase() : ''
    return parameter === 'turbidité' && ['NTU', 'FNU', 'NFU'].includes(hint) ? hint : ''
  }
  if (/^m[3³]$/i.test(symbol)) return 'm³'
  if (/^degrés? celsius$/i.test(symbol)) return '°C'
  return symbol
}

export function isMeasurementFile(declaration, source) {
  return declaration?.dataSourceType === 'SPREADSHEET' && source?.type === 'DECLARATION'
    && !declaration.withdrawnAt && declaration.type !== 'quick-declaration' && !source.metadata?.manualQuickDeclaration
}

function parameterCode(code) {
  if (isVolumeMetricType(code)) return 'volume'
  if (isIndexMetricType(code)) return 'index'
  return code === 'débit prélevé' ? 'débit' : code
}

const calendarDay = value => String(value ?? '').slice(0, 10)
const dayLabel = value => calendarDay(value).split('-').reverse().join('/')
const reunionDay = new Intl.DateTimeFormat('fr-FR', {timeZone: 'Indian/Reunion', dateStyle: 'short'})

export function seriesDateLabel(chunk) {
  const reading = chunk.singleMeasurement
  if (reading && chunk.metadata?.nativeTemporal) {
    const start = Date.parse(reading.periodStart)
    const end = Date.parse(reading.periodEnd)
    if (Number.isFinite(start)) {
      if (!(end > start) || isIndexMetricType(chunk.metadata.parameter)) return formatNativeDate(reading.periodStart)
      const from = reunionDay.format(start)
      const to = reunionDay.format(end - 1)
      if (from !== to) return from + ' – ' + to
      if (end - start < 86_400_000) return formatNativeDate(reading.periodStart) + ' – ' + formatNativeDate(reading.periodEnd)
      return from
    }
  }
  const from = dayLabel(chunk.minDate)
  const to = dayLabel(chunk.maxDate)
  return from && to && from !== to ? from + ' – ' + to : from || to
}

// L'export Aquasys identifie des points de prélèvement avant leur
// association dans PE. Cette indication est réservée à l'affichage.
export function fileParameterFlow(parameter, flowType, declarationType) {
  if (flowType) return flowType
  return declarationType === 'aquasys' && parameter === 'volume' ? POINT_FLOW_TYPES.PRELEVEMENT : null
}

// Un fichier peut contenir plusieurs grandeurs pour la même ligne de
// rapprochement. Les compteurs, fréquences et unités restent indépendants.
export function fileSeries(chunk, {labelsOnly = false, declarationType} = {}) {
  if (chunk.metadata?.nativeTemporal) return [chunk]
  const groups = new Map()
  let latestEnd = ''
  for (const row of chunk.chunkValues ?? []) {
    if (row.valueKind !== 'DECLARED' || row.isOverwritten || row.valueStatus === 'OVERWRITTEN'
      || coerceNumericValue(row.value) === null || !row.metricTypeCode || !Number.isFinite(Date.parse(row.periodStart))) continue
    const parameter = parameterCode(row.metricTypeCode)
    const unit = measurementUnit({parameter, unit: row.unit ?? chunk.metadata?.unit})
    const frequency = row.frequency ?? chunk.metadata?.frequency
    const explicitFlow = chunk.flowType ?? chunk.pointPrelevement?.flowType
      ?? (row.metricTypeCode === 'volume rejeté' ? 'REJET' : row.metricTypeCode.endsWith(' prélevé') ? 'PRELEVEMENT' : null)
    const flowType = fileParameterFlow(parameter, explicitFlow, declarationType)
    const key = JSON.stringify([parameter, unit, frequency, flowType])
    if (!groups.has(key)) groups.set(key, {key, parameter, unit, frequency, flowType, rows: []})
    if (labelsOnly) continue
    groups.get(key).rows.push(row)
    if (calendarDay(row.periodEnd) > latestEnd) latestEnd = calendarDay(row.periodEnd)
  }

  // Les anciens modèles stockaient la dernière date incluse. Les nouveaux
  // stockent le lendemain à minuit, tout en conservant maxDate inclusif.
  const inclusive = chunk.metadata?.provider === 'template_file' && latestEnd === calendarDay(chunk.maxDate)
  return [...groups.values()].map(({key, parameter, unit, frequency, flowType, rows}) => {
    const series = {
      ...chunk, displayId: chunk.id + ':' + key, flowType,
      metadata: {...chunk.metadata, parameter, unit, frequency}
    }
    if (labelsOnly) return series
    const ordered = rows.sort((a, b) => Date.parse(a.periodStart) - Date.parse(b.periodStart))
    let maxDate = ''
    const values = ordered.map(row => {
      const end = Date.parse(row.periodEnd)
      const interval = !isIndexMetricType(parameter) && end > Date.parse(row.periodStart)
      const displayEnd = interval
        ? (inclusive ? calendarDay(row.periodEnd) : new Date(end - 1).toISOString().slice(0, 10))
        : calendarDay(row.periodStart)
      if (displayEnd > maxDate) maxDate = displayEnd
      return {...row, displayEnd}
    })
    return {
      ...series,
      minDate: calendarDay(values[0].periodStart), maxDate,
      chunkValues: values, _count: {chunkValues: values.length},
      singleMeasurement: values.length === 1 ? values[0] : null
    }
  })
}
