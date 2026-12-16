import test from 'ava'
import {formatMeasurementValue, getMeasurementPrecision} from './measurement-format.js'

test('les mesures sont arrondies selon leur grandeur et leur unité, sans zéros superflus', t => {
  for (const [metric, unit, expected] of [
    ['volume', 'm³', '12,6'], ['volume prélevé', 'm3', '12,6'], ['volume rejeté', 'm³', '12,6'],
    ['volume restitué', 'm³', '12,6'], ['débit', 'L/s', '13'], ['débit prélevé', 'l/s', '13'],
    ['débit réservé', 'L/s', '13'], ['débit restitué', 'L/s', '13'],
    ['niveau piézométrique', 'm NGR', '12,57'],
    ['température', 'degrés Celsius', '12,6'], ['température', '°C', '12,6'],
    ['sulfates', 'mg/L', '12,6'], ['nitrates', 'mg/L', '12,6'], ['chlorures', 'mg/l', '12,6'],
    ['conductivité', 'µS/cm', '13'], ['conductivité', 'μS/cm', '13'], ['conductivité', 'microS/cm', '13']
  ]) {
    t.is(formatMeasurementValue('12.56789123456', metric, unit), expected, metric)
    t.is(formatMeasurementValue(0, metric, unit), '0', metric)
  }
  t.is(formatMeasurementValue('999.000000000000001', 'température', 'degrés Celsius'), '999')
  t.is(formatMeasurementValue(null, 'volume', 'm³'), '—')
  t.is(formatMeasurementValue('', 'volume', 'm³'), '—')
})

test('les index et les unités non concernées conservent leurs décimales', t => {
  t.is(getMeasurementPrecision('index', 'm³'), undefined)
  t.is(formatMeasurementValue('999.000000000000001', 'index', 'm³'), '999,000000000000001')
  t.is(formatMeasurementValue('1.2345', 'débit', 'm³/h'), '1,2345')
  t.is(formatMeasurementValue(12.345, 'turbidité', 'FTU'), '12,345')
})
