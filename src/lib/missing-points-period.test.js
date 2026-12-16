import test from 'ava'
import {currentMissingPointsPeriod, missingPointsPeriodOptions} from './missing-points-period.js'

test('la liste permet un mois passé même sans déclaration et limite l’année en cours au mois courant', t => {
  const latest = currentMissingPointsPeriod('month', new Date('2026-03-01T00:00:00Z'))
  t.is(latest, '2026-03')
  t.is(missingPointsPeriodOptions('month', 2025, latest).length, 12)
  t.deepEqual(missingPointsPeriodOptions('month', 2026, latest), [
    {value: '01', label: 'Janvier'}, {value: '02', label: 'Février'}, {value: '03', label: 'Mars'}
  ])
  t.deepEqual(missingPointsPeriodOptions('month', 2027, latest), [])
})

test('les semaines utilisent leur année ISO et incluent la semaine 53 seulement si elle existe', t => {
  t.is(currentMissingPointsPeriod('week', new Date('2021-01-01T12:00:00Z')), '2020-W53')
  t.is(currentMissingPointsPeriod('week', new Date('2025-12-29T12:00:00Z')), '2026-W01')
  t.is(missingPointsPeriodOptions('week', 2020, '2026-W01').length, 53)
  t.is(missingPointsPeriodOptions('week', 2021, '2026-W01').length, 52)
  const firstWeek = missingPointsPeriodOptions('week', 2026, '2026-W01')
  t.is(firstWeek.length, 1)
  t.regex(firstWeek[0].label, /Semaine 1 .*29 déc.*4 janv/)
})
