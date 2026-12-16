import {getParameterMetadata} from '@/components/PrelevementsSeriesExplorer/constants/parameters.js'
import {coerceNumericValue} from '@/utils/number.js'
import {normalizeString} from '@/utils/string.js'

function normalizedUnit(unit) {
  return normalizeString(unit).normalize('NFKC').replaceAll(' ', '')
    .replace(/^(?:micro|u)s/, 'μs')
    .replace(/^degres?celsius$/, '°c')
}

// Keep other units and the exact reading precision supplied by the API.
// An index and a volume may share the same unit.
export function getMeasurementPrecision(metricTypeCode, unit) {
  const parameter = getParameterMetadata(metricTypeCode)
  if (!parameter || ['index', 'pH', 'turbidité'].includes(parameter.parameter)) return undefined
  if (unit && normalizedUnit(unit) !== normalizedUnit(parameter.unit)) return undefined
  return parameter.precision
}

export function formatMeasurementValue(value, metricTypeCode, unit, locale = 'fr-FR') {
  if (coerceNumericValue(value) === null) return '—'
  // Intl accepts decimal strings directly. Keep their precision for indexes.
  const number = typeof value === 'string' ? value.replaceAll(/\s/g, '').replace(',', '.') : value
  const maximumFractionDigits = getMeasurementPrecision(metricTypeCode, unit) ?? 30
  return new Intl.NumberFormat(locale, {maximumFractionDigits}).format(number)
}
