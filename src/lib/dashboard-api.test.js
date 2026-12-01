import test from 'ava'

import {
  buildDashboardMapSearch,
  buildDashboardTerritorySearch,
  buildDashboardWaterResourceSearch
} from './dashboard-api.js'

test('le dashboard peut exclure le corpus de points de sa réponse initiale', t => {
  t.is(
    buildDashboardTerritorySearch({
      includePoints: false,
      period: '2026-08',
      zoneCodes: ['zone-1', 'zone-2']
    }),
    '?zones=zone-1%2Czone-2&period=2026-08&includePoints=false'
  )
})

test('les filtres de volume ne demandent que leur bloc et dédupliquent les sections', t => {
  t.is(buildDashboardTerritorySearch({year: 2025, sections: ['volumesByUsage', 'volumesByUsage'], includePoints: false}), '?year=2025&includePoints=false&sections=volumesByUsage')
})

test('les ressources transmettent uniquement la période et les zones demandées', t => {
  t.is(buildDashboardWaterResourceSearch({zoneCodes: ['DEP-33'], period: 'year', includeIps: true}), '?zones=DEP-33&period=year&includeIps=true')
  t.is(buildDashboardWaterResourceSearch({period: 'week', includeIps: false}), '?period=week')
})

test('le comportement historique du dashboard conserve les points par défaut', t => {
  t.false(buildDashboardTerritorySearch({periodType: 'month'}).includes('includePoints'))
})

test('la carte territoriale transmet les zones sélectionnées', t => {
  t.is(
    buildDashboardMapSearch({scope: 'territory', zoneCodes: ['zone-1', 'zone-2']}),
    '?scope=territory&zones=zone-1%2Czone-2'
  )
})

test('la carte d’activité ne dépend pas des zones du territoire', t => {
  t.is(
    buildDashboardMapSearch({scope: 'activity', zoneCodes: ['zone-1']}),
    '?scope=activity'
  )
})

test('la carte refuse un périmètre inconnu', t => {
  t.throws(() => buildDashboardMapSearch({scope: 'unknown'}), {
    message: 'scope doit valoir territory ou activity.'
  })
})

test('la sélection simple est identifiée même lorsque deux types de zone partagent un code', t => {
  const selection = {zoneId: '22222222-2222-4222-8222-222222222222', zoneCodes: ['DROPT']}
  t.is(buildDashboardTerritorySearch(selection), `?zoneId=${selection.zoneId}`)
  t.is(buildDashboardMapSearch({scope: 'territory', ...selection}), `?scope=territory&zoneId=${selection.zoneId}`)
  t.is(buildDashboardWaterResourceSearch({...selection, period: 'week'}), `?zoneId=${selection.zoneId}&period=week`)
  t.is(buildDashboardMapSearch({scope: 'activity', ...selection}), '?scope=activity')
  t.is(buildDashboardWaterResourceSearch({scope: 'activity', ...selection}), '?scope=activity')
})

test.serial('le mode de visualisation des volumes respecte l’environnement et conserve les filtres et la zone', t => {
  const previous = process.env.NEXT_PUBLIC_DEPLOY_ENV
  t.teardown(() => {
    if (previous === undefined) delete process.env.NEXT_PUBLIC_DEPLOY_ENV
    else process.env.NEXT_PUBLIC_DEPLOY_ENV = previous
  })
  for (const environment of ['prod', 'testing', 'demo']) {
    process.env.NEXT_PUBLIC_DEPLOY_ENV = environment
    for (const origin of ['auto', 'COURS_EAU', 'NON_RENSEIGNEE']) {
      const query = new URLSearchParams(buildDashboardTerritorySearch({
        zoneId: 'dropt', year: 2025, waterBodyTypes: ['SOUTERRAIN'], origin, flowType: 'REJET', sections: ['volumesByUsage']
      }))
      t.is(query.get('origin'), environment === 'prod' ? null : origin)
      t.is(query.get('flowType'), environment === 'prod' ? null : 'REJET')
      t.is(query.get('zoneId'), 'dropt')
      t.is(query.get('waterBodyTypes'), 'SOUTERRAIN')
      t.is(query.get('year'), '2025')
      t.is(query.get('sections'), 'volumesByUsage')
    }
  }
})
