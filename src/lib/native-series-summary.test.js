import test from 'ava'

import {getNativeSeriesSummary} from './native-series-summary.js'

const series = {
  metadata: {nativeTemporal: true, parameter: 'débit', unit: 'L/s'},
  nativeStats: {min: 0, avg: 161.55, max: 250.03, first: 230, last: 31.7},
  _count: {chunkValues: 5}
}

test('Le débit est arrondi au litre par seconde et le minimum nul est conservé', t => {
  t.is(getNativeSeriesSummary(series), 'Moyenne\u00a0162\u00a0L/s · Min.\u00a00\u00a0L/s · Max.\u00a0250\u00a0L/s')
})

test('Le pH reste sans unité et la turbidité reprend uniquement une unité reconnue', t => {
  t.is(getNativeSeriesSummary({...series, metadata: {nativeTemporal: true, parameter: 'pH', unit: 'autre'},
    nativeStats: {min: 7, avg: 7.3578981, max: 8}}), 'Moyenne\u00a07,36 · Min.\u00a07 · Max.\u00a08')
  const single = {...series, _count: {chunkValues: 1}, nativeStats: {min: 0, avg: 0, max: 0}}
  const metadata = {nativeTemporal: true, parameter: 'turbidité', unit: 'autre'}
  t.is(getNativeSeriesSummary({...single, metadata: {...metadata, commentaire: 'NTU'}}), 'Valeur\u00a00\u00a0NTU')
  t.is(getNativeSeriesSummary({...single, metadata: {...metadata, commentaire: 'Sonde arrêtée'}}), 'Valeur\u00a00')
})

test('Les index sont présentés dans l’ordre des relevés, même en cas de baisse', t => {
  const index = {...series, metadata: {...series.metadata, parameter: 'index', unit: 'm3'}}
  t.is(getNativeSeriesSummary(index), 'Premier index\u00a0230\u00a0m³ · Dernier index\u00a031,7\u00a0m³')
  t.is(getNativeSeriesSummary({...index, _count: {chunkValues: 1}}), 'Index relevé\u00a0230\u00a0m³')
})

test('Une valeur à zéro est distincte d’une mesure absente', t => {
  const volume = {flowType: 'PRELEVEMENT', metadata: {nativeTemporal: true, parameter: 'volume', totalWaterVolume: 0}}
  t.is(getNativeSeriesSummary({...volume, _count: {chunkValues: 1}}), '0\u00a0m³ prélevés')
  t.is(getNativeSeriesSummary({...volume, flowType: 'REJET', _count: {chunkValues: 1}}), '0\u00a0m³ rejetés')
  t.is(getNativeSeriesSummary({...volume, _count: {chunkValues: 0}}), '')
  t.is(getNativeSeriesSummary({...series, nativeStats: null}), '')
  t.is(getNativeSeriesSummary({...series, metadata: {}}), '')
})
