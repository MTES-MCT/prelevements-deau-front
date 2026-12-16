import React from 'react'

import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {runInNewContext} from 'node:vm'

import {getMissingPointsReturnURL} from '../../../lib/urls.js'
import test from 'ava'
import {transformSync} from 'next/dist/build/swc/index.js'

const require = createRequire(import.meta.url)

function harness({
  role = 'INSTRUCTOR', permissions = ['exploitation.list'], exploitations = Promise.resolve({success: true, data: []}),
  series = Promise.resolve({success: true, data: {parameters: []}}), pointId = 'point', collectorRight = {}, searchParams = {}
} = {}) {
  const calls = []
  const seriesCalls = []
  const components = new Map()
  const componentRequire = specifier => {
    if (specifier.startsWith('@/components/')) {
      const component = () => null
      components.set(specifier, component)
      return {__esModule: true, default: component}
    }
    if (specifier === '@/server/actions/points-prelevement.js') return {
      getPointPrelevementAction: async () => ({success: true, data: {id: pointId, right: {permissions, ...collectorRight}}}),
      getExploitationsByPointIdAction: async id => { calls.push(id); return exploitations }
    }
    if (specifier === '@/server/actions/series.js') return {
      getAggregatedSeriesOptionsAction: (scope, options) => {
        seriesCalls.push({scope, options})
        return series
      }
    }
    if (specifier === '@/server/actions/user.js') return {getCurrentSessionInfo: async () => ({data: {role, declarantRole: collectorRight.editScope === 'COLLECTOR' ? 'COLLECTEUR' : undefined}})}
    if (specifier === '@/server/actions/collector-points.js') return {getMyCollectorPointManagementAction: async () => ({success: true, data: {enabled: true}})}
    if (specifier === '@/server/actions/audit-events.js') return {getResourceAuditHistoryAction: async () => ({success: false})}
    if (specifier === '@/lib/urls.js') return {getMissingPointsReturnURL, getNewExploitationURL: ({idPoint}) => `/exploitations/new?point=${idPoint}`, getPointPrelevementURL: point => `/points-prelevement/${point.id}`}
    if (specifier === '@/utils/point-prelevement.js') return {getPointPrelevementLabel: () => 'Point'}
    if (specifier === '@/app/metadata-utils.js') return {buildPageTitle: () => ({title: 'Point'})}
    if (specifier === '@/dsfr-bootstrap/index.js') return {StartDsfrOnHydration: () => null}
    if (specifier === '@codegouvfr/react-dsfr/Alert') return {Alert: () => null}
    if (specifier === 'next/navigation') return {notFound: () => { throw new Error('notFound') }, redirect: url => { throw new Error(`redirect:${url}`) }}
    return require(specifier)
  }
  const filename = new URL('page.js', import.meta.url)
  const {code} = transformSync(readFileSync(filename, 'utf8'), {filename: filename.pathname, jsc: {parser: {syntax: 'ecmascript', jsx: true}, transform: {react: {runtime: 'automatic'}}, target: 'es2022'}, module: {type: 'commonjs'}})
  const compiled = {exports: {}}
  runInNewContext('(function(require, module, exports) {' + code + '\n})', {})(componentRequire, compiled, compiled.exports)
  return {calls, seriesCalls, components, page: () => compiled.exports.default({params: Promise.resolve({id: 'point'}), searchParams: Promise.resolve(searchParams)})}
}

function elements(element) {
  if (!React.isValidElement(element)) return []
  return [element, ...React.Children.toArray(element.props.children).flatMap(elements)]
}

function findBoundary(tree, promiseName) {
  return elements(tree).find(element => element.type === React.Suspense && element.props.children.props[promiseName])
}

test('les séries du point démarrent côté serveur sans bloquer la fiche ni les exploitations', async t => {
  const series = Promise.withResolvers()
  const flow = harness({permissions: ['pp.volumes.read', 'exploitation.list'], series: series.promise})
  const shell = await flow.page()
  t.deepEqual(flow.calls, ['point'])
  t.is(flow.seriesCalls.length, 1)
  t.deepEqual([...flow.seriesCalls[0].scope.pointIds], ['point'])
  t.false(flow.seriesCalls[0].options.forbiddenOnAccessDenied)
  const boundary = findBoundary(shell, 'seriesPromise')
  t.is(boundary.props.fallback.props.role, 'status')
  const chart = boundary.props.children.type(boundary.props.children.props)
  const list = findBoundary(shell, 'exploitationsPromise').props.children
  t.truthy(await list.type(list.props))
  const data = {parameters: [{name: 'volume'}], initialSeries: [{response: Promise.resolve({values: []})}]}
  series.resolve({success: true, data})
  const explorer = await chart
  t.is(explorer.type, flow.components.get('@/components/points-prelevement/series-explorer.js'))
  t.is(explorer.props.seriesOptions, data)
  t.is(explorer.props.pointIds, flow.seriesCalls[0].scope.pointIds)
  t.is(flow.seriesCalls.length, 1)
})

test('les droits sur les mesures sont indépendants du droit de lister les exploitations', async t => {
  for (const [role, permissions, canRead] of [
    ['ADMIN', [], true], ['DECLARANT', [], true], ['INSTRUCTOR', ['pp.volumes.read'], true],
    ['INSTRUCTOR', ['exploitation.list'], false], [null, ['pp.volumes.read'], false]
  ]) {
    const flow = harness({role, permissions})
    const shell = await flow.page()
    t.is(Boolean(findBoundary(shell, 'seriesPromise')), canRead)
    t.is(flow.seriesCalls.length, canRead ? 1 : 0)
  }
})

test('un refus ou une erreur sur les mesures reste limité aux graphiques', async t => {
  for (const code of [403, 500]) {
    const flow = harness({role: 'ADMIN', series: Promise.resolve({success: false, code, error: 'Détail interne'})})
    const shell = await flow.page()
    const chart = findBoundary(shell, 'seriesPromise').props.children
    const alert = await chart.type(chart.props)
    t.is(alert.props.severity, 'error')
    t.is(alert.props.title, 'Graphiques indisponibles')
    t.false(alert.props.description.includes('Détail interne'))
    t.is(alert.props.description.includes('accès'), code === 403)
    t.truthy(findBoundary(shell, 'exploitationsPromise'))
  }
})

test('la fiche rend son identité et sa localisation pendant le chargement des exploitations', async t => {
  const deferred = Promise.withResolvers()
  const flow = harness({exploitations: deferred.promise, permissions: ['exploitation.list', 'exploitation.create']})
  let shell
  const page = flow.page().then(element => { shell = element })
  await new Promise(resolve => setImmediate(resolve))
  t.truthy(shell)
  const rendered = elements(shell)
  t.true(rendered.some(element => element.type === flow.components.get('@/components/points-prelevement/point-identification.js')))
  t.true(rendered.some(element => element.type === flow.components.get('@/components/points-prelevement/point-localisation.js')))
  const boundary = findBoundary(shell, 'exploitationsPromise')
  t.is(boundary.props.fallback.props.role, 'status')
  t.deepEqual(flow.calls, ['point'])
  const pendingList = boundary.props.children.type(boundary.props.children.props)
  deferred.resolve({success: true, data: [{id: 'exploitation'}]})
  const list = elements(await pendingList).find(element => element.type === flow.components.get('@/components/exploitations/exploitations-list.js'))
  t.deepEqual(list.props.exploitations, [{id: 'exploitation'}])
  t.true(list.props.canCreate)
  t.is(list.props.createHref, '/exploitations/new?point=point')
  await page
})

test('un agent sans droit de liste et un utilisateur non identifié ne chargent aucune exploitation', async t => {
  for (const role of ['INSTRUCTOR', null]) {
    const flow = harness({role, permissions: [], exploitations: new Promise(() => {})})
    const rendered = elements(await flow.page())
    t.deepEqual(flow.calls, [])
    t.false(rendered.some(element => element.type === React.Suspense))
  }
})

test('un déclarant consulte les exploitations autorisées par l’API sans droit de création', async t => {
  const authorized = [{id: 'delegated-exploitation'}, {id: 'other-delegated-exploitation'}]
  for (const permissions of [[], ['exploitation.create']]) {
    const flow = harness({role: 'DECLARANT', permissions, exploitations: Promise.resolve({success: true, data: authorized})})
    const boundary = findBoundary(await flow.page(), 'exploitationsPromise')
    t.deepEqual(flow.calls, ['point'])
    const list = elements(await boundary.props.children.type(boundary.props.children.props)).find(element => element.type === flow.components.get('@/components/exploitations/exploitations-list.js'))
    t.deepEqual(list.props.exploitations, authorized)
    t.false(list.props.canCreate)
    t.is(list.props.createHref, undefined)
  }
})

test('un administrateur conserve la liste et la création sans permission territoriale explicite', async t => {
  const flow = harness({role: 'ADMIN', permissions: []})
  const boundary = findBoundary(await flow.page(), 'exploitationsPromise')
  const list = elements(await boundary.props.children.type(boundary.props.children.props)).find(element => element.type === flow.components.get('@/components/exploitations/exploitations-list.js'))
  t.deepEqual(flow.calls, ['point'])
  t.true(list.props.canCreate)
  t.is(list.props.createHref, '/exploitations/new?point=point')
})

test('une erreur de chargement ne devient pas une liste vide d’exploitations', async t => {
  const flow = harness({exploitations: Promise.resolve({success: false, error: 'Erreur interne', code: 500})})
  const boundary = findBoundary(await flow.page(), 'exploitationsPromise')
  const result = await boundary.props.children.type(boundary.props.children.props)
  t.is(result.props.severity, 'error')
  t.is(result.props.title, 'Exploitations indisponibles')
  t.false(Object.hasOwn(result.props, 'exploitations'))
  t.false(result.props.description.includes('Erreur interne'))
})

test('un droit de lecture seul ne propose pas de création après le chargement différé', async t => {
  const flow = harness()
  const boundary = findBoundary(await flow.page(), 'exploitationsPromise')
  const list = elements(await boundary.props.children.type(boundary.props.children.props)).find(element => element.type === flow.components.get('@/components/exploitations/exploitations-list.js'))
  t.false(list.props.canCreate)
  t.is(list.props.createHref, undefined)
})

test('une redirection canonique ne lance ni séries ni exploitations du mauvais point', async t => {
  const flow = harness({role: 'ADMIN', pointId: 'canonical'})
  await t.throwsAsync(flow.page(), {message: 'redirect:/points-prelevement/canonical'})
  t.deepEqual(flow.calls, [])
  t.deepEqual(flow.seriesCalls, [])
})

test('une capacité collecteur ouvre la création ciblée sans droit agent', async t => {
  const flow = harness({role: 'DECLARANT', permissions: [], collectorRight: {canCreateExploitation: true, editScope: 'COLLECTOR'}})
  const boundary = findBoundary(await flow.page(), 'exploitationsPromise')
  const rendered = elements(await boundary.props.children.type(boundary.props.children.props))
  const list = rendered.find(element => element.type === flow.components.get('@/components/exploitations/exploitations-list.js'))
  t.true(list.props.canCreate)
  t.is(list.props.createHref, '/exploitations/new?point=point')
})

test('depuis une liste filtrée, la fiche propose le retour à la même page', async t => {
  const returnTo = '/tableau-de-bord/points-sans-declaration?period=2026-10&q=Moulin&page=3'
  const fromList = await harness({searchParams: {returnTo}}).page()
  const back = elements(fromList).find(element => element.props.children === 'Retour aux points sans déclaration')
  t.is(back.props.href, returnTo)
  const direct = await harness().page()
  t.false(elements(direct).some(element => element.props.children === 'Retour aux points sans déclaration'))
})
