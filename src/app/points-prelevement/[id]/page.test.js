import React from 'react'

import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {runInNewContext} from 'node:vm'

import {getMissingPointsReturnURL} from '../../../lib/urls.js'
import test from 'ava'
import {transformSync} from 'next/dist/build/swc/index.js'

const require = createRequire(import.meta.url)

function harness({role = 'INSTRUCTOR', permissions = ['exploitation.list'], exploitations = Promise.resolve({success: true, data: []}), pointId = 'point', collectorRight = {}, searchParams = {}} = {}) {
  const calls = []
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
  return {calls, components, page: () => compiled.exports.default({params: Promise.resolve({id: 'point'}), searchParams: Promise.resolve(searchParams)})}
}

function elements(element) {
  if (!React.isValidElement(element)) return []
  return [element, ...React.Children.toArray(element.props.children).flatMap(elements)]
}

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
  const boundary = rendered.find(element => element.type === React.Suspense)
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
    const boundary = elements(await flow.page()).find(element => element.type === React.Suspense)
    t.deepEqual(flow.calls, ['point'])
    const list = elements(await boundary.props.children.type(boundary.props.children.props)).find(element => element.type === flow.components.get('@/components/exploitations/exploitations-list.js'))
    t.deepEqual(list.props.exploitations, authorized)
    t.false(list.props.canCreate)
    t.is(list.props.createHref, undefined)
  }
})

test('un administrateur conserve la liste et la création sans permission territoriale explicite', async t => {
  const flow = harness({role: 'ADMIN', permissions: []})
  const boundary = elements(await flow.page()).find(element => element.type === React.Suspense)
  const list = elements(await boundary.props.children.type(boundary.props.children.props)).find(element => element.type === flow.components.get('@/components/exploitations/exploitations-list.js'))
  t.deepEqual(flow.calls, ['point'])
  t.true(list.props.canCreate)
  t.is(list.props.createHref, '/exploitations/new?point=point')
})

test('une erreur de chargement ne devient pas une liste vide d’exploitations', async t => {
  const flow = harness({exploitations: Promise.resolve({success: false, error: 'Erreur interne', code: 500})})
  const boundary = elements(await flow.page()).find(element => element.type === React.Suspense)
  const result = await boundary.props.children.type(boundary.props.children.props)
  t.is(result.props.severity, 'error')
  t.is(result.props.title, 'Exploitations indisponibles')
  t.false(Object.hasOwn(result.props, 'exploitations'))
  t.false(result.props.description.includes('Erreur interne'))
})

test('un droit de lecture seul ne propose pas de création après le chargement différé', async t => {
  const flow = harness()
  const boundary = elements(await flow.page()).find(element => element.type === React.Suspense)
  const list = elements(await boundary.props.children.type(boundary.props.children.props)).find(element => element.type === flow.components.get('@/components/exploitations/exploitations-list.js'))
  t.false(list.props.canCreate)
  t.is(list.props.createHref, undefined)
})

test('une redirection canonique ne lance pas la lecture des exploitations du mauvais point', async t => {
  const flow = harness({pointId: 'canonical'})
  await t.throwsAsync(flow.page(), {message: 'redirect:/points-prelevement/canonical'})
  t.deepEqual(flow.calls, [])
})

test('une capacité collecteur ouvre la création ciblée sans droit agent', async t => {
  const flow = harness({role: 'DECLARANT', permissions: [], collectorRight: {canCreateExploitation: true, editScope: 'COLLECTOR'}})
  const boundary = elements(await flow.page()).find(element => element.type === React.Suspense)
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
