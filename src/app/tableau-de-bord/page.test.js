import React from 'react'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {runInNewContext} from 'node:vm'

import test from 'ava'
import {transformSync} from 'next/dist/build/swc/index.js'
import {renderToStaticMarkup} from 'react-dom/server'

const require = createRequire(import.meta.url)

function compile(file, stubs) {
  const filename = new URL(file, import.meta.url)
  const {code} = transformSync(readFileSync(filename, 'utf8'), {filename: filename.pathname, jsc: {parser: {syntax: 'ecmascript', jsx: true}, transform: {react: {runtime: 'automatic'}}, target: 'es2022'}, module: {type: 'commonjs'}})
  const compiled = {exports: {}}
  runInNewContext('(function(require, module, exports) {' + code + '\n})', {})(name => stubs[name] ?? require(name), compiled, compiled.exports)
  return compiled.exports
}

function harness({role = 'DECLARANT', declarantRole = 'PRELEVEUR', permissions = [], canCreate = true, sessionError = false, user = {id: 'user'}} = {}) {
  const summary = Promise.withResolvers()
  const calls = []
  const territoryOptions = []
  let dashboardData = {scope: role}
  const actions = compile('../../components/dashboard/dashboard-declaration-actions.js', {
    '@/server/request-cache.js': {cachePerRequest: fn => {
      const results = new Map()
      return key => {
        if (!results.has(key)) results.set(key, fn(key))
        return results.get(key)
      }
    }},
    'next/link': {__esModule: true, default: ({children, href}) => React.createElement('a', {href}, children)},
    '@/components/campaigns/campaign-common.js': {CampaignInvitations: ({summary}) => summary?.items?.length ? React.createElement('p', null, 'Campagne reçue') : null},
    '@/server/actions/campaigns.js': {getCampaignSummaryAction: () => { calls.push('campaigns'); return summary.promise }},
    '@/server/actions/declarations.js': {getAllowedDeclarationTypesAction: async options => {
      calls.push(options.includePreleveurs ? 'full-types' : 'types')
      return {success: true, data: {data: [], meta: {canCreateDeclaration: canCreate}}}
    }}
  })
  const page = compile('page.js', {
    'next/navigation': {forbidden: () => { throw new Error('forbidden') }},
    '@/components/dashboard/dashboard-page.js': {__esModule: true, default: () => null},
    '@/components/dashboard/dashboard-declaration-actions.js': actions,
    '@/dsfr-bootstrap/index.js': {StartDsfrOnHydration: () => null},
    '@/server/actions/user.js': {getCurrentSessionInfo: async () => sessionError ? {success: false, error: 'Indisponible', code: 503} : {success: true, data: {role, declarantRole, permissions, user}}},
    '@/server/actions/dashboard.js': {getDashboardTerritoryAction: async options => {
      territoryOptions.push(options)
      calls.push('territory')
      return {success: true, data: dashboardData}
    }}
  })
  return {
    page: (searchParams = {}) => page.default({searchParams: Promise.resolve(searchParams)}),
    setDashboard: data => { dashboardData = data },
    actions: actions.default, summary, calls, territoryOptions
  }
}

test('un rafraîchissement du même utilisateur et de la même URL réinitialise les anciens chiffres et droits', async t => {
  const flow = harness({role: 'ADMIN'})
  const firstSnapshot = {
    scope: 'TERRITORY', selectedZoneCodes: ['zone-a'],
    zones: [{code: 'zone-a', permissions: ['zone.dashboard.read']}],
    metrics: {totalPoints: 10}
  }
  flow.setDashboard(firstSnapshot)
  const first = (await flow.page()).props.children[1]
  const same = (await flow.page()).props.children[1]
  t.is(first.key, same.key)
  t.is(first.key.length, 43, 'La clé de rafraîchissement ne duplique pas le périmètre dans le HTML')
  for (const snapshot of [
    {...firstSnapshot, metrics: {totalPoints: 11}},
    {...firstSnapshot, selectedZoneCodes: [], zones: []},
    {...firstSnapshot, zones: [{code: 'zone-a', permissions: []}]}
  ]) {
    flow.setDashboard(snapshot)
    const refreshed = (await flow.page()).props.children[1]
    t.not(refreshed.key, first.key)
    t.deepEqual(refreshed.props.initialDashboard, snapshot)
  }
})

test('la page démarre les indicateurs séparément avec les filtres et le territoire autorisés', async t => {
  for (const role of ['ADMIN', 'DECLARANT', 'INSTRUCTOR']) {
    const flow = harness({role, permissions: ['zone.dashboard.read']})
    flow.setDashboard({scope: role, selectedZoneId: 'mandat-valide', selectedZoneCodes: ['zone-valide']})
    const dashboard = (await flow.page({period: '2025-08', year: '2025', waterBodyTypes: 'SOUTERRAIN', zones: 'sage-1,sage-2', zoneId: 'ancienne-zone'})).props.children[1]
    t.deepEqual(flow.territoryOptions[0].sections, role === 'DECLARANT' ? ['context'] : ['context', 'metrics'])
    t.true(dashboard.props.initialStatistics instanceof Promise)
    t.deepEqual(flow.territoryOptions[1], {
      ...dashboard.props.initialFilters,
      sections: ['registeredPrelevements', 'volumesByUsage'],
      ...(role === 'ADMIN' ? {zoneCodes: ['zone-valide']} : {zoneId: 'mandat-valide'})
    })
    t.deepEqual(dashboard.props.initialFilters, {
      includePoints: false, period: '2025-08', periodType: undefined, year: '2025', origin: 'auto', flowType: 'PRELEVEMENT',
      waterBodyTypes: 'SOUTERRAIN', waterBodyType: undefined, ...(role === 'ADMIN' && {zoneCodes: ['sage-1', 'sage-2']})
    })
  }
})

test('les chiffres du tableau de bord n’attendent pas les invitations, qui restent dans Suspense', async t => {
  const flow = harness()
  const result = await flow.page()
  const dashboard = result.props.children[1]
  t.is(dashboard.props.initialDashboard.scope, 'DECLARANT')
  t.deepEqual(flow.calls, ['types', 'campaigns', 'territory'])
  const boundary = dashboard.props.declarationActions
  t.is(boundary.type, React.Suspense)
  const content = boundary.props.children
  const pending = content.type(content.props)
  t.deepEqual(flow.calls, ['types', 'campaigns', 'territory'])
  flow.summary.resolve({success: true, data: {data: {items: [{id: 'campaign'}]}}})
  const html = renderToStaticMarkup(await pending)
  t.true(html.includes('Campagne reçue'))
  t.false(html.includes('Autres déclarations'))
  t.true(html.includes('/mes-declarations/new'), 'La campagne ne masque pas un autre mode encore disponible')
})

test('le préleveur sans campagne conserve la création de déclaration', async t => {
  const flow = harness()
  flow.summary.resolve({success: true, data: {data: {items: []}}})
  const html = renderToStaticMarkup(await flow.actions({isPreleveur: true}))
  t.deepEqual(flow.calls, ['types', 'campaigns'])
  t.false(html.includes('Campagne reçue'))
  t.true(html.includes('Déclarer mes prélèvements en eau'))
  t.true(html.includes('/mes-declarations/new'))
})

test('le collecteur ne déclenche pas de lecture des invitations préleveur', async t => {
  const flow = harness({declarantRole: 'COLLECTEUR'})
  const dashboard = (await flow.page()).props.children[1]
  const content = dashboard.props.declarationActions.props.children
  const html = renderToStaticMarkup(await content.type(content.props))
  t.deepEqual(flow.calls, ['types', 'territory'])
  t.true(html.includes('Déclarer mes prélèvements'))
  t.false(html.includes('Autres déclarations'))
})

test('un instructeur sans mandat accède au contexte vide et les autres rôles restent filtrés', async t => {
  const forbidden = harness({role: 'PUBLIC'})
  await t.throwsAsync(forbidden.page(), {message: 'forbidden'})
  t.deepEqual(forbidden.calls, [])
  const allowed = harness({role: 'INSTRUCTOR', permissions: []})
  allowed.setDashboard({scope: 'TERRITORY', zones: [], selectedZoneCodes: [], selectedZoneId: null})
  const dashboard = (await allowed.page()).props.children[1]
  t.is(dashboard.props.declarationActions, null)
  t.deepEqual(allowed.calls, ['territory'])
})

test('les déclarations impossibles ne deviennent pas une action cliquable pendant le chargement', async t => {
  const flow = harness({canCreate: false})
  flow.summary.resolve({success: false, error: 'Indisponible'})
  t.is(renderToStaticMarkup(await flow.actions({isPreleveur: true})), '')
})

test('une session indisponible affiche un lien de reprise sans demander de données territoriales', async t => {
  for (const flow of [harness({sessionError: true}), harness({role: 'ADMIN', user: null})]) {
    const body = renderToStaticMarkup(await flow.page())
    t.regex(body, /Votre session n’a pas pu être vérifiée/)
    t.regex(body, /href="\/tableau-de-bord">Réessayer/)
    t.notRegex(body, /Mon activité|Chiffres clés/)
    t.deepEqual(flow.calls, [])
  }
})
