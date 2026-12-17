import test from 'ava'
import {fileChartPoints, formatFileDate, measurementAxis, nativePeriodLabel, volumeTimeline} from './file-chart-data.js'

test('La largeur de l’axe tient compte des milliers, des décimales et de l’unité', t => {
  const volumes = measurementAxis(0, 918482, 'm³')
  t.is(volumes.valueFormatter(800000), '800\u202f000')
  t.true(volumes.width > measurementAxis(0, 600, 'm³').width)
  t.true(volumes.width > measurementAxis(0, 918482).width)
  const levels = measurementAxis(-81.201, -81.2, 'm NGR')
  t.true(levels.width > measurementAxis(0, 82, 'm NGR').width)
  t.is(levels.valueFormatter(-81.2005), '-81,2005')
  t.true(Number.isFinite(measurementAxis(0, 0).width))
})

test('Un zéro est une mesure, les mois sans volume restent vides', t => {
  const rows = [
    {periodStart: '2025-09-01', periodEnd: '2025-09-25', value: '415647'},
    {periodStart: '2024-12-01', periodEnd: '2025-01-06', value: '603549'},
    {periodStart: '2025-02-01', periodEnd: '2025-03-01', value: null},
    {periodStart: '2025-05-28', periodEnd: '2025-06-30', value: '0'}
  ]
  const {periods, minimum, maximum, start, end} = volumeTimeline(rows)
  t.deepEqual(periods.map(p => p.volume), [603549, 0, 415647])
  t.is(periods[0].middle, Date.parse('2024-12-19'))
  t.is(start, Date.parse('2024-12-01'))
  t.is(end, Date.parse('2025-09-25'))
  t.is(minimum, 0)
  t.is(maximum, 603549)
  t.is(periods[1].row, rows[3])
})

test('Les périodes imbriquées restent distinctes même si leur milieu coïncide', t => {
  const {periods, end} = volumeTimeline([
    {periodStart: '2026-01-01', periodEnd: '2026-01-07', value: '4,5'},
    {periodStart: '2026-01-02', periodEnd: '2026-01-06', value: '2'}
  ])
  t.is(end, Date.parse('2026-01-07'))
  t.deepEqual(periods.map(p => [p.count, p.index, p.volume]), [[2, 0, 4.5], [2, 1, 2]])
})

test('Les mesures de la série restent distinctes, y compris les zéros', t => {
  const rows = [
    {periodStart: '2025-01-10', value: '12,5'},
    {periodStart: '2025-02-02', value: '0.0000'},
    {periodStart: '2025-02-03', value: null},
    {periodStart: '2025-03-01', value: '123456789012345678.40'}
  ]
  const points = fileChartPoints(rows)
  t.deepEqual(points.slice(0, 3).map(point => point.value), [12.5, 0, null])
  t.is(points[3].row.value, '123456789012345678.40')
  t.is(points[0].date.toISOString(), '2025-01-10T00:00:00.000Z')
})

test('Un échantillon ne coupe pas la courbe, un changement de segment oui', t => {
  const points = fileChartPoints([
    {periodStart: '2026-09-01', segment: 0, value: '1'},
    {periodStart: '2026-09-10', segment: 0, value: '5'},
    {periodStart: '2026-09-12', segment: 1, value: '0'}
  ])
  t.deepEqual(points.map(point => point.value), [1, 5, null, 0])
  t.is(points[2].row, undefined)
  t.is(nativePeriodLabel(points[2].row), 'Aucune mesure')
})

test('Les dates du modèle restent calendaires et les relevés horodatés sont affichés en heure de Paris', t => {
  t.is(formatFileDate('2025-01-06T00:00:00.000Z'), '06/01/2025')
  t.is(formatFileDate('2026-09-30T22:15:00Z'), '01/10/2026 00:15:00')
  t.is(formatFileDate(null), '—')
})

test('Les périodes à La Réunion ne comptent pas le lendemain à minuit', t => {
  const periodStart = '2026-09-30T20:00:00Z'
  t.is(nativePeriodLabel({periodStart, periodEnd: '2026-10-01T20:00:00Z'}), '01/10/2026')
  t.is(nativePeriodLabel({periodStart, periodEnd: '2026-10-31T20:00:00Z'}), '01/10/2026 – 31/10/2026')
  const period = nativePeriodLabel({periodStart, periodEnd: '2026-09-30T20:15:00Z'})
  t.regex(period, /01\/10\/2026.*00:00:00.*00:15:00.*fin exclue/)
})
