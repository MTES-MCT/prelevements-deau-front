import test from 'ava'
import {excludedSeriesExplanation, fileSeries, isMeasurementFile, measurementUnit, seriesDateLabel} from './file-measurements.js'

test('Le motif d’une exclusion est précisé uniquement quand il est connu', t => {
  const explanation = instructionComment => excludedSeriesExplanation({instructionComment})
  t.regex(explanation('AUTO_REPLACED_BY_INGEST'), /nouvel import/)
  t.regex(explanation('AUTO_REPLACED_BY_CONNECTOR_INGEST'), /nouvel import/)
  t.regex(explanation('AUTO_REPLACED_BY_QUICK_DECLARATION'), /saisie rapide/)
  t.regex(excludedSeriesExplanation({parsingInfo: {issues: [{code: 'OVERLAPPING_SERIES'}]}}), /deux fois/)
  t.is(explanation('Texte interne'), explanation(null))
  t.notRegex(explanation(null), /remplac|import|saisie/)
})

test('Symboles des unités du modèle et du suivi détaillé', t => {
  t.is(measurementUnit({unit: 'm3'}), 'm³')
  t.is(measurementUnit({unit: 'degrés Celsius'}), '°C')
  t.is(measurementUnit({unit: 'm NGR'}), 'm NGR')
  t.is(measurementUnit({parameter: 'pH', unit: 'autre'}), '')
  const turbidity = {parameter: 'turbidité', unit: 'autre'}
  t.is(measurementUnit({...turbidity, commentaire: ' NTU '}), 'NTU')
  t.is(measurementUnit({...turbidity, commentaire: 'Sonde NTU en panne'}), '')
  t.is(measurementUnit({...turbidity, unit: 'FNU', commentaire: 'NTU'}), 'FNU')
  t.is(measurementUnit({...turbidity, parameter: 'débit', commentaire: 'NTU'}), '')
})

const row = {metricTypeCode: 'volume', valueKind: 'DECLARED', periodStart: '2025-01-06', periodEnd: '2025-02-03', unit: 'm3', value: '0'}

test('Un fichier classique mixte garde ses séries séparées, ignore les valeurs calculées et conserve le zéro', t => {
  const values = [row, {...row, metricTypeCode: 'index'}, {...row, value: '2', periodStart: '2024-12-01', periodEnd: '2025-01-06'},
    {...row, valueKind: 'COMPUTED'}, {...row, value: null}, {...row, valueStatus: 'OVERWRITTEN'}]
  const chunk = {id: 'abc', metadata: {provider: 'template_file'}, chunkValues: values, maxDate: '2025-02-03'}
  const series = fileSeries(chunk)
  t.is(series.length, 2)
  t.deepEqual(series[0].chunkValues.map(v => v.value), ['2', '0'])
  t.is(series[0].maxDate, '2025-02-03')
  t.is(series[1].singleMeasurement.value, '0')
  t.is(series[1].maxDate, '2025-01-06')
  t.not(series[1].displayId, series[0].displayId)
  t.is(values[0], row)
  t.deepEqual(fileSeries({...chunk, chunkValues: []}), [])
  t.is(fileSeries({...chunk, maxDate: '2025-02-02'})[0].maxDate, '2025-02-02')
})

test('Aquasys garde le même libellé avant et après association sans convertir un rejet explicite', t => {
  const pending = {id: 'ligne', metadata: {}, chunkValues: [row]}
  const options = {declarationType: 'aquasys'}
  t.is(fileSeries(pending, options)[0].flowType, 'PRELEVEMENT')
  t.is(fileSeries(pending, {...options, labelsOnly: true})[0].flowType, 'PRELEVEMENT')
  t.is(fileSeries({...pending, flowType: 'REJET'}, options)[0].flowType, 'REJET')
  t.is(fileSeries(pending, {declarationType: 'template-file'})[0].flowType, null)
  t.is(pending.flowType, undefined)
})

test('Un fichier peut combiner plusieurs fréquences ou unités pour une même grandeur', t => {
  const chunk = {id: 'abc', chunkValues: [row, {...row, unit: 'L'}, {...row, frequency: '1 week'}]}
  t.is(fileSeries(chunk).length, 3)
  t.deepEqual(fileSeries(chunk, {labelsOnly: true}).map(s => s.metadata.unit), ['m³', 'L', 'm³'])
})

test('Le calendrier réunionnais conserve le jour du relevé et le dernier jour couvert', t => {
  const chunk = {metadata: {nativeTemporal: true, parameter: 'volume'}, singleMeasurement: {
    periodStart: '2026-01-31T20:00:00Z', periodEnd: '2026-02-28T20:00:00Z', value: '0'
  }}
  t.is(seriesDateLabel(chunk), '01/02/2026 – 28/02/2026')
  t.deepEqual(fileSeries(chunk), [chunk])
  t.is(seriesDateLabel({...chunk, metadata: {nativeTemporal: true, parameter: 'index'}}), '01/02/2026 00:00:00')
})

test('Seuls les fichiers déposés partagent cet aperçu', t => {
  const source = {type: 'DECLARATION'}
  const declaration = {type: 'gidaf', dataSourceType: 'SPREADSHEET'}
  t.true(isMeasurementFile(declaration, source))
  t.false(isMeasurementFile({...declaration, type: 'quick-declaration'}, source))
  t.false(isMeasurementFile({...declaration, dataSourceType: 'API'}, source))
  t.false(isMeasurementFile(declaration, {type: 'API'}))
  t.false(isMeasurementFile(declaration, {...source, metadata: {manualQuickDeclaration: true}}))
})
