import test from 'ava'
import {currentReunionSeries, currentReunionSource, groupReunionSeries, orderReunionEntries} from './reunion-points.js'

const declaration = {declarationType: {code: 'reunion_multi_param'}}
const point = (id, name) => ({id, pointPrelevementId: id, pointPrelevementName: name, reunionPoint: true})
const sources = [
  point('one', '27 - Captage Nord'),
  point('two', '109 - Captage Sud'),
  point('three', '261 - Captage Est')
]

test('La saisie respecte le nom des points réunionnais et garde les autres emplacements', t => {
  const unrelated = {...point('other', '1 - Autre territoire'), reunionPoint: false}
  const entries = [sources[0], unrelated, sources[1], sources[2]]
  const result = orderReunionEntries(entries, x => x.pointPrelevementName)
  t.deepEqual(result.map(x => x.id), ['three', 'other', 'one', 'two'])
  t.is(result[1], unrelated)
  t.is(entries[0], sources[0])
})

test('Sans formulaire détaillé, aucune série ne change de place', t => {
  t.is(currentReunionSeries(sources, {type: 'file'}), sources)
})

test('Seule la version écartée du même point qui a été remplacée figure dans l’historique', t => {
  const old = {...sources[0], id: 'old', seriesKey: 'debit', instructionStatus: 'REJECTED'}
  const selected = {...sources[0], id: 'selected', seriesKey: 'debit:dn-selection', instructionStatus: 'VALIDATED'}
  const other = {...sources[1], seriesKey: 'debit', instructionStatus: 'REJECTED'}
  const pending = {...sources[0], id: 'pending', seriesKey: 'pH', instructionStatus: 'PENDING'}
  const chunks = [old, selected, other, pending, sources[2]]
  const groups = groupReunionSeries(chunks, declaration)
  t.deepEqual(groups.map(g => g.key), ['three', 'one', 'two'])
  t.deepEqual(groups[1].versions, [old])
  t.deepEqual(currentReunionSeries(chunks, declaration), [sources[2], pending, selected, other])
  t.deepEqual(currentReunionSeries([old], declaration), [old])
})

test('La période du résumé ignore le 1er octobre de la série remplacée et conserve le fichier original', t => {
  const old = {...sources[0], seriesKey: 'volume', instructionStatus: 'REJECTED', maxDate: '2026-10-01'}
  const selected = {...sources[0], seriesKey: 'volume:dn-selection', instructionStatus: 'VALIDATED', maxDate: '2026-09-30'}
  const source = {chunks: [old, selected]}
  t.deepEqual(currentReunionSource(source, declaration).chunks.map(c => c.maxDate), ['2026-09-30'])
  t.is(currentReunionSource(source, {type: 'file'}), source)
  t.is(source.chunks.length, 2)
})
