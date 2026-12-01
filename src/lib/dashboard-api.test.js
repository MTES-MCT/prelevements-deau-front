import test from 'ava'

import {
  buildDashboardMapSearch,
  buildMissingPointsSearch,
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

test('le tableau de bord peut demander l’origine par défaut ou explicite sans changer la section historique', t => {
  for (const origin of ['auto', 'COURS_EAU', 'NON_RENSEIGNEE']) {
    const query = new URLSearchParams(buildDashboardTerritorySearch({origin, flowType: 'PRELEVEMENT', sections: ['volumesByUsage']}))
    t.is(query.get('origin'), origin)
    t.is(query.get('flowType'), 'PRELEVEMENT')
    t.is(query.get('sections'), 'volumesByUsage')
  }
})

test('la liste des points conserve territoire, période, filtre, recherche et pagination dans une URL copiable', t => {
  const params = new URLSearchParams(buildMissingPointsSearch({
    zoneCodes: ['SAGE-A', 'SAGE-B'], periodType: 'month', period: '2026-10', q: ' Verger & Aulnes ', usageId: 'irrigation', page: 2, pageSize: 50
  }))
  t.deepEqual(Object.fromEntries(params), {zones: 'SAGE-A,SAGE-B', periodType: 'month', period: '2026-10', q: 'Verger & Aulnes', usageId: 'irrigation', page: '2', pageSize: '50'})
  t.is(buildMissingPointsSearch({zoneId: 'a', zoneCodes: ['b'], q: '  ', usageId: ''}), '?zoneId=a')
})

test('la recherche la plus longue acceptée reste utilisable dans un lien direct', t => {
  const q = 'é'.repeat(200)
  t.is(new URLSearchParams(buildMissingPointsSearch({q: ` ${q}x `})).get('q'), q)
  t.is(new URLSearchParams(buildMissingPointsSearch({q: ['a', 'b']})).has('q'), false)
})
