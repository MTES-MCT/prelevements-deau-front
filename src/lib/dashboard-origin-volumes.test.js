import test from 'ava'

import {getOriginChartWindow, getYearDates} from './dashboard-origin-volumes.js'

const dates = getYearDates(2024)
const origins = [{code: 'A', label: 'Source', color: '#225599'}, {code: 'B', label: 'Plan d’eau', color: '#662211'}]
const byOrigin = [
  {code: 'A', days: [{date: '2024-01-03', volume: 0}], months: [{date: '2024-01-01', volume: 0}], coarsePeriods: []},
  {code: 'B', days: [{date: '2024-01-04', volume: 2}], months: [{date: '2024-01-01', volume: 31}], coarsePeriods: [{start: '2024-01-05', end: '2024-01-31'}]}
]

test('le curseur couvre chaque date du calendrier et une borne exclusive', t => {
  t.is(dates.length, 367)
  t.is(dates[59].getDate(), 29)
  t.is(dates.at(-1).getFullYear(), 2025)
  t.is(getYearDates(2025).length, 366)
  t.deepEqual(getYearDates(null), [])
})

test('les courbes annuelles séparent les origines, préservent zéro et les trous', t => {
  const annual = getOriginChartWindow(origins, byOrigin, dates, [0, 366])
  t.false(annual.daily)
  t.is(annual.periods.length, 12)
  t.deepEqual(annual.series.map(s => s.data.slice(0, 2).map(p => p.y)), [[0, null], [31, null]])
})

test('31 jours au plus et une mesure journalière pour chaque courbe autorisent le zoom journalier', t => {
  const jan = getOriginChartWindow(origins.slice(0, 1), byOrigin, dates, [0, 31])
  t.true(jan.daily)
  t.deepEqual(jan.series[0].data.slice(0, 4).map(p => p.y), [null, null, 0, null])
  t.false(getOriginChartWindow(origins.slice(0, 1), byOrigin, dates, [0, 32]).daily)
  t.true(getOriginChartWindow(origins, byOrigin, dates, [0, 4]).daily)
})

test('le moindre intervalle grossier sélectionné conduit au mensuel et conserve le mois entier', t => {
  const mixed = getOriginChartWindow(origins, byOrigin, dates, [4, 7])
  t.true(mixed.monthlyFallback)
  t.is(mixed.periods.length, 1)
  t.deepEqual(mixed.series.map(s => s.data[0].y), [0, 31])
  t.true(getOriginChartWindow(origins, byOrigin, dates, [31, 32]).monthlyFallback)
  t.true(getOriginChartWindow(origins.concat({code: 'UNKNOWN'}), byOrigin, dates, [0, 4]).monthlyFallback)
})
