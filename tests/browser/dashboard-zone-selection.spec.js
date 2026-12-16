import {randomUUID} from 'node:crypto'
import {readFileSync} from 'node:fs'

import {test, expect} from '@playwright/test'
import {encode} from 'next-auth/jwt'

const frontUrl = 'https://127.0.0.1:3443'
const fixtureUrl = 'http://127.0.0.1:3431'
test.use({ignoreHTTPSErrors: true, reducedMotion: 'reduce'})

test.beforeEach(async ({page}) => {
  await page.route('**/*', route => [frontUrl, 'http://127.0.0.1:3417'].includes(new URL(route.request().url()).origin)
    ? route.continue() : route.abort())
})

const dep33 = '00000000-0000-4000-8000-000000000033'
const sage = '00000000-0000-4000-8000-000000000101'
const ptge = '00000000-0000-4000-8000-000000000102'

async function chooseZone(page, trigger, name) {
  await trigger.click()
  await page.getByRole('listbox').getByRole('option', {name}).click()
  await expect(trigger).toHaveAttribute('aria-expanded', 'false')
}

async function openDashboard(page, context, role, {stations = false, holdCampaign = false, holdStatistics = false, search = '', noZones = false, onlyOne = false, collector = false, origins = false} = {}) {
  const declarantRole = role === 'DECLARANT' ? (collector ? 'COLLECTEUR' : 'PRELEVEUR') : null
  const apiToken = `browser-test-dashboard-${role.toLowerCase()}-${collector ? 'collector-' : ''}${origins ? 'origin-fixture-' : ''}${randomUUID()}`
  const id = '11111111-1111-4111-8111-111111111111'
  const cookie = await encode({
    secret: 'browser-tests-only-never-a-real-secret',
    token: {
      sub: id, token: apiToken, role, permissions: noZones ? [] : ['zone.dashboard.read'],
      declarantRole,
      apiExpiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      infoRefreshedAt: Date.now(),
      userInfo: {id, firstName: 'Camille', email: 'dashboard@example.test', declarantRole}
    },
    maxAge: 3600
  })
  await context.addCookies(['next-auth.session-token', '__Secure-next-auth.session-token'].map(name => ({
    name, value: cookie, url: frontUrl, httpOnly: true, secure: true, sameSite: 'Lax'
  })))
  const headers = {authorization: `Bearer ${apiToken}`}
  const requests = async (all = false) => {
    const response = await context.request.get(`${fixtureUrl}/api/__dashboard-requests${all ? '?all' : ''}`, {headers})
    expect(response.ok()).toBe(true)
    const reads = await response.json()
    // Count figure reads separately from the lightweight SSR bootstrap.
    return all ? reads : reads.filter(item => !item.sections?.includes('context'))
  }
  const control = async data => {
    const response = await context.request.post(`${fixtureUrl}/api/__dashboard-control`, {headers, data})
    expect(response.ok()).toBe(true)
  }
  if (stations || holdCampaign || holdStatistics || noZones || onlyOne) await control({stations, holdCampaign, holdStatistics, noZones, onlyOne})
  await page.goto(noZones ? `${frontUrl}/` : `${frontUrl}/tableau-de-bord${search}`, {waitUntil: 'commit'})
  const trigger = page.getByRole('button', {name: role === 'DECLARANT' ? 'Territoire' : 'Filtrer le contenu de la page par :', exact: true})
  if (noZones) return {trigger, requests, control}
  await expect(trigger).toBeVisible()
  if (role === 'ADMIN') {
    await expect(trigger).toContainText('Gironde')
    if (!holdStatistics) await expect(page).toHaveURL(/zones=DEP-33/)
  } else {
    await expect(trigger.getByText(role === 'DECLARANT' ? 'Dropt' : 'Gironde', {exact: true})).toBeVisible()
  }
  // The flow chart can request its own volumes before the first poll.
  await expect.poll(async () => (await requests()).filter(read => read.sections === 'registeredPrelevements,volumesByUsage').length).toBe(1)
  return {trigger, requests, control}
}

function getDynamicChunk(moduleKey) {
  const build = new URL('../../.next/', import.meta.url)
  const manifest = JSON.parse(readFileSync(new URL('react-loadable-manifest.json', build), 'utf8'))
  const renderer = manifest[moduleKey]
  const chunk = renderer.files.find(file => file.endsWith('.js') && readFileSync(new URL(file, build), 'utf8').includes(renderer.id + ':'))
  expect(chunk).toBeTruthy()
  return '**/_next/' + chunk
}

test('les points sont demandés pendant le téléchargement du moteur de carte', async ({page, context}) => {
  const chunk = getDynamicChunk('components/dashboard/dashboard-points-map-loader.js -> @/components/dashboard/dashboard-points-map.js')
  const waiting = Promise.withResolvers()
  const release = Promise.withResolvers()
  await page.route(chunk, async route => {
    waiting.resolve()
    await release.promise
    await route.fallback()
  })
  try {
    const {requests} = await openDashboard(page, context, 'INSTRUCTOR')
    await page.getByRole('heading', {name: 'Ressources et prélèvements de mon territoire'}).scrollIntoViewIfNeeded()
    await waiting.promise
    await expect.poll(async () => (await requests(true)).filter(item => item.pathname === '/api/dashboard/map').length).toBe(1)
    await expect(page.locator('.dashboard-points-map-shell')).toHaveCount(0)
  } finally {
    release.resolve()
  }
  await expect(page.locator('.dashboard-points-map-shell')).toBeVisible()
})

test.describe('Tableau de bord administrateur', () => {
  test('ADMIN : les agrégations lentes ne bloquent pas la carte ni les filtres', async ({page, context}) => {
    const {trigger, control, requests} = await openDashboard(page, context, 'ADMIN', {
      holdStatistics: true,
      search: '?periodType=month&period=2026-08&year=2025&waterBodyTypes=SOUTERRAIN'
    })
    try {
      await expect(page.getByRole('status').filter({hasText: 'Chargement des indicateurs du territoire…'})).toBeVisible()
      await expect.poll(async () => (await requests(true)).some(item => item.pathname === '/api/dashboard/map')).toBe(true)
      const initialRequests = (await requests(true)).filter(item => item.pathname === '/api/dashboard/territory')
      expect(initialRequests).toHaveLength(2)
      expect(initialRequests[0].parameters.sections).toBe('context,metrics')
      expect(initialRequests[1].parameters.sections).toBe('registeredPrelevements,volumesByUsage')

      // Changing scope can cancel the slow initial read without dropping URL filters.
      await trigger.click()
      await page.getByRole('option', {name: /Lot-et-Garonne/}).click()
      await page.getByRole('button', {name: 'Appliquer', exact: true}).click()
      await expect(page.locator('#withdrawn-year')).toHaveValue('2025')
      await expect(page.locator('#dashboard-declaration-period')).toHaveValue('2026-08')
      const lastRequest = (await requests()).at(-1)
      expect(lastRequest).toMatchObject({zones: 'DEP-33,DEP-47', year: '2025', period: '2026-08', waterBodyTypes: 'SOUTERRAIN'})
      await expect(trigger).toContainText('Gironde + 1 autre')
    } finally {
      await control({releaseStatus: 200})
    }
    await expect(trigger).toContainText('Gironde + 1 autre')
    await trigger.click()
    await expect(page.getByRole('option', {name: /Lot-et-Garonne/})).toHaveAttribute('aria-selected', 'true')
    await page.getByRole('button', {name: 'Annuler', exact: true}).click()
  })
})

test('une erreur des indicateurs laisse la carte disponible et peut être retentée', async ({page, context}) => {
  const {requests, control} = await openDashboard(page, context, 'ADMIN', {holdStatistics: true})
  await control({releaseStatus: 503})
  await expect(page.getByText('Les indicateurs du territoire n’ont pas pu être chargés.')).toBeVisible()
  await expect(page.getByText('Aucun prélèvement enregistré pour les zones sélectionnées.')).toHaveCount(0)
  await page.getByRole('button', {name: 'Réessayer', exact: true}).click()
  await expect(page.locator('#withdrawn-year')).toHaveValue('2026')
  expect((await requests()).length).toBe(2)
})

test('les invitations lentes ne bloquent ni les chiffres ni les filtres du déclarant', async ({page, context}) => {
  const {trigger, control, requests} = await openDashboard(page, context, 'DECLARANT', {holdCampaign: true})
  try {
    await expect(page.getByRole('heading', {name: 'Chiffres clés de mon territoire'})).toBeVisible()
    await expect(page.getByRole('status').filter({hasText: 'Chargement de vos déclarations…'})).toBeVisible()
    await expect.poll(async () => (await requests(true)).some(item => item.pathname === '/api/campaigns/summary')).toBe(true)
    await chooseZone(page, trigger, /PTGE/)
    await expect(page.getByRole('img', {name: 'Volumes prélevés par usage', exact: true})).toContainText('80 m³')
  } finally {
    await control({releaseCampaign: true})
  }
  await expect(page.getByRole('status').filter({hasText: 'Chargement de vos déclarations…'})).toBeHidden()
  expect((await requests(true)).filter(item => item.pathname === '/api/campaigns/summary')).toHaveLength(1)
})

test.describe('Tableau de bord administrateur', () => {
  test('ADMIN : cases, actions groupées et recherche restent locales jusqu’à Appliquer', async ({page, context}, testInfo) => {
    const {trigger, requests} = await openDashboard(page, context, 'ADMIN')
    await trigger.click()
    await page.getByRole('option', {name: /Lot-et-Garonne/}).click()
    await page.getByRole('option', {name: /Dropt/}).click()
    await expect(trigger).toContainText('Gironde')
    await page.getByRole('button', {name: 'Tout désélectionner', exact: true}).click()
    await expect(page.getByRole('button', {name: 'Appliquer', exact: true})).toBeDisabled()
    await expect(page.getByText('Sélectionnez au moins une zone.', {exact: true})).toBeVisible()
    await page.getByRole('button', {name: 'Tout sélectionner', exact: true}).click()
    const search = page.getByRole('textbox', {name: /Rechercher dans/})
    await search.fill('gironde')
    await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(1)
    await page.getByRole('button', {name: 'Désélectionner les résultats', exact: true}).click()
    await page.getByRole('button', {name: 'Sélectionner les résultats', exact: true}).click()
    await page.getByRole('button', {name: 'Désélectionner les résultats', exact: true}).click()
    await search.fill('')
    await expect(page.getByRole('option', {name: /Gironde/})).toHaveAttribute('aria-selected', 'false')
    await expect(page.getByRole('option', {name: /Lot-et-Garonne/})).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByRole('option', {name: /Dropt/})).toHaveAttribute('aria-selected', 'true')
    expect((await requests()).length).toBe(1)
    await page.screenshot({path: testInfo.outputPath('selection-zones-admin.png'), fullPage: false})

    await page.getByRole('button', {name: 'Appliquer', exact: true}).click()
    await expect.poll(async () => (await requests()).length).toBe(2)
    await expect(trigger).toContainText('Lot-et-Garonne')
    const [initialRequest, appliedRequest] = await requests()
    expect(initialRequest.zones).toBe('DEP-33')
    expect(appliedRequest.zones).toBe('DEP-47,SAGE-DROPT')
    await expect(page).toHaveURL(/zones=DEP-47%2CSAGE-DROPT/)

    // Return to the same set in a different toggle order: no server refresh.
    await trigger.click()
    await page.getByRole('option', {name: /Lot-et-Garonne/}).click()
    await page.getByRole('option', {name: /Lot-et-Garonne/}).click()
    await expect(page.getByRole('button', {name: 'Appliquer', exact: true})).toBeDisabled()
    await page.getByRole('button', {name: 'Annuler', exact: true}).click()
    await expect(page.getByRole('listbox')).toBeHidden()
    expect((await requests()).length).toBe(2)
  })

  test('ADMIN : annuler, Échap et clic extérieur abandonnent le brouillon sans actualisation', async ({page, context}) => {
    const {trigger, requests} = await openDashboard(page, context, 'ADMIN')
    for (const close of ['cancel', 'escape', 'outside', 'trigger']) {
      await trigger.click()
      await expect(page.getByRole('option', {name: /Lot-et-Garonne/})).toHaveAttribute('aria-selected', 'false')
      await page.getByRole('option', {name: /Lot-et-Garonne/}).click()
      if (close === 'cancel') await page.getByRole('button', {name: 'Annuler', exact: true}).click()
      if (close === 'escape') await page.keyboard.press('Escape')
      if (close === 'outside') await page.getByRole('heading', {name: 'Bonjour Camille,', exact: true}).click()
      if (close === 'trigger') await trigger.click()
      await expect(page.getByRole('listbox')).toBeHidden()
      await expect(trigger).toContainText('Gironde')
      expect((await requests()).length).toBe(1)
    }
  })

  test('ADMIN : le périmètre affiché reste stable pendant le chargement et après une erreur', async ({page, context}) => {
    const {trigger, requests, control} = await openDashboard(page, context, 'ADMIN')
    const initialUrl = page.url()
    await control({holdNext: true})
    await trigger.click()
    await page.getByRole('option', {name: /Lot-et-Garonne/}).click()
    await page.getByRole('button', {name: 'Appliquer', exact: true}).click()
    await expect.poll(async () => (await requests()).length).toBe(2)
    await expect(page.getByRole('status').filter({hasText: 'Actualisation du tableau de bord...'})).toBeVisible()
    await expect(trigger).toHaveAttribute('aria-disabled', 'true')
    await expect(trigger).toContainText('Gironde')
    await expect(trigger).not.toContainText('Lot-et-Garonne')
    expect(page.url()).toBe(initialUrl)
    await control({releaseStatus: 503})
    await expect(page.getByText('Erreur synthétique de chargement du territoire', {exact: true})).toBeVisible()
    await expect(trigger).toHaveAttribute('aria-disabled', 'false')
    await expect(trigger).toContainText('Gironde')
    expect(page.url()).toBe(initialUrl)

    // Retry from the committed selection, not from the failed draft.
    await control({holdNext: true})
    await trigger.click()
    await expect(page.getByRole('option', {name: /Lot-et-Garonne/})).toHaveAttribute('aria-selected', 'false')
    await page.getByRole('option', {name: /Lot-et-Garonne/}).click()
    await page.getByRole('button', {name: 'Appliquer', exact: true}).click()
    await expect.poll(async () => (await requests()).length).toBe(3)
    await expect(trigger).toContainText('Gironde')
    await expect(trigger).not.toContainText('Lot-et-Garonne')
    await control({releaseStatus: 200})
    await expect(trigger).toHaveAttribute('aria-disabled', 'false')
    await expect(page).toHaveURL(/zones=DEP-33%2CDEP-47/)
    expect((await requests()).length).toBe(3)
  })
})

test('les lectures des ressources sont parallèles et ne bloquent ni la carte ni les filtres', async ({page, context}) => {
  const release = Promise.withResolvers()
  const intercepted = Promise.withResolvers()
  await page.route('**/api/dashboard/water-resources/piezometry?**', async route => {
    intercepted.resolve()
    await release.promise
    await route.continue()
  })
  try {
    const {requests} = await openDashboard(page, context, 'ADMIN', {stations: true})
    await intercepted.promise
    await expect.poll(async () => (await requests(true)).some(item => item.pathname.endsWith('/flows'))).toBe(true)
    await page.locator('.dashboard-points-map-shell').scrollIntoViewIfNeeded()
    await expect(page.getByRole('checkbox', {name: /Mesures de débit/})).toBeVisible()
    // A territory read must complete while the unrelated piezometry read is held.
    await page.locator('#dashboard-declaration-period').selectOption('2026-08')
    await expect(page.locator('#dashboard-declaration-period')).toHaveValue('2026-08')
    await expect.poll(async () => (await requests()).length).toBe(2)
    expect((await requests()).at(-1).sections).toBe('registeredPrelevements')
  } finally {
    release.resolve()
  }
})

test('année et période rechargent leur bloc et préservent les filtres confirmés après erreur', async ({page, context}) => {
  const {requests, control} = await openDashboard(page, context, 'ADMIN')
  await expect.poll(async () => (await requests(true)).filter(item => item.pathname.includes('/water-resources/')).length).toBe(2)
  const resourcesBefore = (await requests(true)).filter(item => item.pathname.includes('/water-resources/')).length
  await page.locator('#withdrawn-year').selectOption('2025')
  await expect(page.locator('#withdrawn-year')).toHaveValue('2025')
  expect((await requests()).at(-1).sections).toBe('volumesByUsage')
  await expect(page.getByRole('img', {name: 'Volumes prélevés par usage', exact: true})).toContainText('10 m³')
  await expect(page.locator('#dashboard-declaration-period')).toHaveValue('2026-09')
  expect((await requests(true)).filter(item => item.pathname.includes('/water-resources/')).length).toBe(resourcesBefore)

  await control({holdNext: true})
  await page.locator('#dashboard-declaration-period').selectOption('2026-08')
  await expect.poll(async () => (await requests()).length).toBe(3)
  await expect(page.locator('#dashboard-declaration-period')).toHaveValue('2026-09')
  await control({releaseStatus: 503})
  await expect(page.getByText('Erreur synthétique de chargement du territoire', {exact: true})).toBeVisible()
  await expect(page.locator('#dashboard-declaration-period')).toHaveValue('2026-09')
  await expect(page.locator('#withdrawn-year')).toHaveValue('2025')
})

test('les stations restent disponibles sur la carte avant le rendu différé du graphique', async ({page, context}) => {
  await openDashboard(page, context, 'ADMIN', {stations: true})
  await page.locator('.dashboard-points-map-shell').scrollIntoViewIfNeeded()
  await expect(page.getByRole('checkbox', {name: /Mesures de débit/})).toBeVisible()
  await expect(page.getByRole('figure')).toHaveCount(0)
  await page.getByRole('heading', {name: 'Débits des cours d’eau', exact: true}).scrollIntoViewIfNeeded()
  await expect(page.getByRole('figure')).toBeVisible()
})

test('les choix de stations survivent aux changements de période et de mode', async ({page, context}) => {
  const stations = [1, 2].map(index => ({
    id: `synthetic-piezometer-${index}`, type: 'PIEZOMETER', label: `Piézomètre synthétique ${index}`,
    stationCode: `SYNTHETIC-PIEZO-${index}`, zones: [],
    values: [{at: '2026-09-01T00:00:00Z', depth: index, levelNgf: 10 - index}],
    ips: {status: 'AVAILABLE', values: [{at: '2026-09-01T00:00:00Z', value: index / 10, referenceYears: 20}]}
  }))
  let heldRead
  await page.route('**/api/dashboard/water-resources/piezometry?**', async route => {
    if (heldRead) await heldRead.promise
    await route.fulfill({json: {source: 'Source synthétique', warnings: [], stations}})
  })
  await openDashboard(page, context, 'ADMIN', {stations: true})
  const first = page.getByRole('checkbox', {name: 'Piézomètre synthétique 1', exact: true})
  const second = page.getByRole('checkbox', {name: 'Piézomètre synthétique 2', exact: true})
  await page.getByRole('button', {name: 'Afficher uniquement Piézomètre synthétique 1', exact: true}).click()
  await expect(first).toBeChecked()
  await expect(second).not.toBeChecked()

  heldRead = Promise.withResolvers()
  try {
    await page.locator('#piezometry-period').selectOption('five-years')
    await expect(first).toHaveCount(0)
  } finally {
    heldRead.resolve()
    heldRead = null
  }
  await expect(first).toBeChecked()
  await expect(second).not.toBeChecked()
  // DSFR places the visible label over its radio input.
  await page.getByText('Profondeur', {exact: true}).click()
  await expect(page.getByRole('radio', {name: 'Profondeur', exact: true})).toBeChecked()
  await expect(page.locator('#piezometry-period')).toHaveValue('month')
  await expect(first).toBeChecked()
  await expect(second).not.toBeChecked()

  const flow = page.getByRole('checkbox', {name: 'Station synthétique du Dropt', exact: true})
  await flow.uncheck()
  await page.locator('#flow-period').selectOption('month')
  await expect(page.locator('#flow-period')).toBeEnabled()
  await expect(flow).not.toBeChecked()
})

test('une URL query est restaurée dès la première lecture des indicateurs, les anciens fragments migrent', async ({page, context}) => {
  const {requests} = await openDashboard(page, context, 'ADMIN')
  await page.goto(`${frontUrl}/tableau-de-bord?zones=DEP-47&periodType=month&period=2026-08&year=2025&waterBodyTypes=SOUTERRAIN#dashboard?flowPeriod=month`)
  await expect(page.locator('#withdrawn-year')).toHaveValue('2025')
  await expect(page.locator('#dashboard-declaration-period')).toHaveValue('2026-08')
  await expect.poll(async () => (await requests()).length).toBe(2)
  await page.reload()
  await expect(page.locator('#withdrawn-year')).toHaveValue('2025')
  await expect.poll(async () => (await requests()).length).toBe(3)
  expect((await requests()).at(-1).zones).toBe('DEP-47')

  await page.goto(`${frontUrl}/tableau-de-bord#dashboard?zones=DEP-47&periodType=month&period=2026-08&year=2025&waterBodyTypes=SOUTERRAIN&flowPeriod=month`)
  await expect(page.locator('#withdrawn-year')).toHaveValue('2025')
  await expect.poll(() => new URL(page.url()).searchParams.get('zones')).toBe('DEP-47')
  expect(new URL(page.url()).hash).toBe('#dashboard?flowPeriod=month')
  await expect.poll(async () => (await requests()).length).toBe(5)
  await page.reload()
  await expect(page.locator('#withdrawn-year')).toHaveValue('2025')
  await expect.poll(async () => (await requests()).length).toBe(6)
})

for (const profile of ['INSTRUCTOR', 'PRELEVEUR', 'COLLECTEUR']) {
  test(`${profile} : un seul territoire, du choix au retour sur le tableau de bord`, async ({page, context}, testInfo) => {
    const agent = profile === 'INSTRUCTOR'
    const initial = agent ? 'Gironde' : 'Dropt'
    const {trigger, requests} = await openDashboard(page, context, agent ? 'INSTRUCTOR' : 'DECLARANT', {
      collector: profile === 'COLLECTEUR', stations: true,
      search: `?zoneId=${ptge}&zones=DEP-47&year=2025#dashboard?zones=DEP-47&flowPeriod=month`
    })
    const chart = page.getByRole('img', {name: 'Volumes prélevés par usage', exact: true})
    const mapReads = list => list.filter(item => item.pathname === '/api/dashboard/map')
    const activityReads = list => list.filter(item => item.parameters.scope === 'activity')
    await expect(chart).toContainText(agent ? '10 m³' : '30 m³')
    await expect(trigger.getByText(initial, {exact: true})).toBeVisible()
    await expect(page).not.toHaveURL(/[?&](?:zones|zoneId)=/)
    const bootstrap = (await requests(true)).find(item => item.parameters.sections?.includes('context'))
    expect(bootstrap.parameters).not.toHaveProperty('zoneId')
    expect(bootstrap.parameters).not.toHaveProperty('zones')
    if (!agent) {
      await trigger.click()
      const options = page.getByRole('listbox').getByRole('option')
      await expect(options).toHaveCount(2)
      await expect(options.nth(0)).toHaveAccessibleName(/Dropt.*SAGE/)
      await expect(options.nth(1)).toHaveAccessibleName(/Vallée du Dropt.*PTGE/)
      await page.keyboard.press('Escape')
      await expect.poll(async () => activityReads(await requests(true)).length).toBe(3)
    }
    const initialBadge = trigger.getByText(agent ? 'Département' : 'SAGE', {exact: true})
    const initialColor = await initialBadge.evaluate(element => getComputedStyle(element).backgroundColor)
    await chooseZone(page, trigger, /PTGE/)
    await expect(chart).toContainText('40 m³')
    const ptgeBadge = trigger.getByText('PTGE', {exact: true})
    await expect(ptgeBadge).toBeVisible()
    const ptgeColor = await ptgeBadge.evaluate(element => getComputedStyle(element).backgroundColor)
    expect(ptgeColor).not.toBe(initialColor)
    expect(ptgeColor).not.toBe('rgba(0, 0, 0, 0)')
    if (agent) await trigger.locator('..').screenshot({path: testInfo.outputPath('selecteur-ptge.png')})
    await expect(page.locator('#withdrawn-year')).toHaveValue('2025')
    const data = await requests(true)
    expect(data.filter(item => item.pathname === '/api/dashboard/territory').at(-1).parameters.zoneId).toBe(ptge)
    if (agent) {
      await expect.poll(async () => mapReads(await requests(true)).at(-1)?.parameters.zoneId).toBe(ptge)
    } else {
      expect(activityReads(data)).toHaveLength(3)
      expect(activityReads(data).every(item => !item.parameters.zoneId && !item.parameters.zones)).toBe(true)
      expect(mapReads(data)).toHaveLength(1)
      // Territorial stations are read when the declarant reaches that section.
      await page.getByRole('contentinfo').scrollIntoViewIfNeeded()
    }
    await expect.poll(async () => (await requests(true)).filter(item => item.pathname.includes('/water-resources/') && item.parameters.zoneId === ptge).length).toBe(2)
    expect(new URL(page.url()).hash).toContain('flowPeriod=month')
    await page.reload()
    await expect(trigger.getByText(initial, {exact: true})).toBeVisible()
    await expect(chart).toContainText(agent ? '10 m³' : '30 m³')
    await chooseZone(page, trigger, /PTGE/)
    await expect(chart).toContainText('40 m³')
    await page.goto(`${frontUrl}/healthz`)
    await page.goBack()
    await expect(trigger.getByText(initial, {exact: true})).toBeVisible()
  })
}

test('le choix simple permet de rechercher au clavier et applique uniquement un changement de territoire', async ({page, context}) => {
  const {trigger, requests} = await openDashboard(page, context, 'INSTRUCTOR')
  const listbox = page.getByRole('listbox')
  const search = trigger.locator('..').getByRole('textbox', {name: /Rechercher/})

  await expect(trigger).toBeEnabled()
  await trigger.press('Enter')
  await expect(listbox).toBeVisible()
  await expect(listbox).not.toHaveAttribute('aria-multiselectable', 'true')
  await expect(listbox.getByRole('option', {selected: true})).toHaveAccessibleName(/Gironde/)
  await expect(page.getByRole('button', {name: /Appliquer|Tout sélectionner|Tout désélectionner/})).toHaveCount(0)
  await expect(search).toBeFocused()
  await search.fill('ptge')
  await expect(listbox.getByRole('option')).toHaveCount(1)
  await search.press('Escape')
  await expect(listbox).toBeHidden()
  await expect(trigger).toBeFocused()
  await expect(trigger).toContainText('Gironde')

  await trigger.press('ArrowDown')
  await expect(search).toHaveValue('')
  await listbox.getByRole('option', {selected: true}).click()
  await expect(listbox).toBeHidden()
  expect(await requests()).toHaveLength(1)

  await trigger.press('Enter')
  await search.fill('ptge')
  await search.press('ArrowDown')
  const matchingZone = listbox.getByRole('option', {name: /Vallée du Dropt/})
  await expect(matchingZone).toBeFocused()
  await matchingZone.press('Enter')
  await expect(listbox).toBeHidden()
  await expect(trigger).toBeFocused()
  await expect(trigger).toContainText('Vallée du Dropt')
  await expect.poll(async () => (await requests()).length).toBe(2)
  expect((await requests()).at(-1)).toMatchObject({zoneId: ptge})
  await trigger.click()
  await expect(listbox.getByRole('option', {selected: true})).toHaveAccessibleName(/Vallée du Dropt/)
  await expect(listbox.getByRole('option', {selected: false})).toHaveCount(3)
})

test('deux changements rapides gardent les derniers chiffres même si les codes de zone coïncident', async ({page, context}) => {
  const {trigger, control, requests} = await openDashboard(page, context, 'INSTRUCTOR')
  const chart = page.getByRole('img', {name: 'Volumes prélevés par usage', exact: true})
  await control({holdNext: true})
  try {
    await chooseZone(page, trigger, /SAGE/)
    await expect.poll(async () => (await requests()).at(-1)?.zoneId).toBe(sage)
    await chooseZone(page, trigger, /PTGE/)
    await expect(chart).toContainText('80 m³')
  } finally {
    await control({releaseStatus: 200})
  }
  await expect(trigger.getByText('Vallée du Dropt', {exact: true})).toBeVisible()
  await expect(chart).toContainText('80 m³')
  await control({holdNext: true})
  await chooseZone(page, trigger, /SAGE/)
  await expect.poll(async () => (await requests()).at(-1)?.zoneId).toBe(sage)
  await control({releaseStatus: 503})
  await expect(page.getByText('Erreur synthétique de chargement du territoire', {exact: true})).toBeVisible()
  await expect(trigger.getByText('Vallée du Dropt', {exact: true})).toBeVisible()
  await expect(chart).toContainText('80 m³')
})

for (const role of ['INSTRUCTOR', 'DECLARANT']) {
  test(`${role} : aucune zone accessible ne déclenche de lecture territoriale`, async ({page, context}) => {
    const {requests, trigger} = await openDashboard(page, context, role, {noZones: true})
    if (role === 'INSTRUCTOR') {
      await expect(page.getByText('Vous n’avez accès à aucune zone sur ce tableau de bord.')).toBeVisible()
    } else {
      await expect(page.getByRole('heading', {name: 'Mon activité'})).toBeVisible()
      await expect(page.getByRole('heading', {name: 'Chiffres clés de mon territoire'})).toHaveCount(0)
    }
    await expect(page).toHaveURL(/\/tableau-de-bord(?:[?#]|$)/)
    await expect(trigger).toHaveCount(0)
    const menu = page.getByRole('button', {name: 'Menu', exact: true})
    if (await menu.isVisible()) await menu.click()
    await expect(page.getByRole('navigation', {name: 'Menu principal'}).getByRole('link', {name: 'Tableau de bord', exact: true})).toBeVisible()
    // During the redirect from /, WebKit can prefetch the page before the final document navigation.
    const territoryReads = (await requests(true)).filter(item => item.pathname.startsWith('/api/dashboard/') && item.parameters.scope !== 'activity')
    const sectionsRead = new Set(territoryReads.map(item => item.parameters.sections))
    expect(sectionsRead).toEqual(new Set([role === 'INSTRUCTOR' ? 'context,metrics' : 'context']))
  })
}

test('le mandat par défaut est visible avant hydratation et un agent mono-zone ne peut pas le désélectionner', async ({page, context}) => {
  const {trigger, control} = await openDashboard(page, context, 'INSTRUCTOR', {onlyOne: true})
  await expect(trigger).toBeDisabled()
  await expect(trigger).toHaveAttribute('aria-expanded', 'false')
  await control({onlyOne: false})
  const release = Promise.withResolvers()
  await page.route(/\/_next\/static\/.*\.js(?:\?.*)?$/, async route => {
    await release.promise
    await route.fallback()
  })
  try {
    await page.goto(`${frontUrl}/tableau-de-bord?zoneId=${ptge}`, {waitUntil: 'commit'})
    await expect(trigger.getByText('Gironde', {exact: true})).toBeVisible()
    await expect(trigger).toHaveAttribute('aria-expanded', 'false')
    await expect(trigger).toBeDisabled()
  } finally {
    release.resolve()
  }
  await expect(trigger).toBeEnabled()
  await trigger.click()
  await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(4)
  await page.getByRole('option', {name: /PTGE/}).click()
  await expect(page.getByRole('img', {name: 'Volumes prélevés par usage', exact: true})).toContainText('80 m³')
})

test('les indicateurs du mandat autorisé démarrent avant le JavaScript et ne sont lus qu’une fois', async ({page, context}) => {
  const release = Promise.withResolvers()
  await page.route(/\/_next\/static\/.*\.js(?:\?.*)?$/, async route => {
    await release.promise
    await route.fallback()
  })
  let dashboard
  try {
    dashboard = await openDashboard(page, context, 'INSTRUCTOR')
    expect(await dashboard.requests()).toMatchObject([{zoneId: dep33, sections: 'registeredPrelevements,volumesByUsage'}])
    await expect(dashboard.trigger).toBeDisabled()
  } finally {
    release.resolve()
  }
  await expect(page.getByRole('img', {name: 'Volumes prélevés par usage', exact: true})).toContainText('20 m³')
  expect(await dashboard.requests()).toHaveLength(1)
})

test('revenir au tableau de bord après la révocation du mandat affiche ses droits actuels', async ({page, context}) => {
  const {trigger, control, requests} = await openDashboard(page, context, 'INSTRUCTOR')
  const chart = page.getByRole('img', {name: 'Volumes prélevés par usage', exact: true})
  await expect(chart).toContainText('20 m³')
  await page.locator('main a[href="/points-prelevement"]').first().click()
  await expect(page).toHaveURL(/\/points-prelevement/)
  await control({revokeZone: dep33, holdNext: true})
  await page.goBack()
  try {
    await expect(page.getByRole('status').filter({hasText: 'Chargement de votre tableau de bord…'})).toBeVisible()
    await expect.poll(async () => (await requests()).length).toBe(2)
    await expect(trigger).toHaveCount(0)
    await expect(chart).toHaveCount(0)
  } finally {
    await control({releaseStatus: 200})
  }
  await expect(trigger.getByText('Lot-et-Garonne', {exact: true})).toBeVisible()
  await expect(chart).toContainText('40 m³')
})

test('un mandat retiré entre deux lectures recharge les indicateurs et le sélecteur sur la zone autorisée', async ({page, context}) => {
  const {trigger, control} = await openDashboard(page, context, 'INSTRUCTOR')
  const chart = page.getByRole('img', {name: 'Volumes prélevés par usage', exact: true})
  await chooseZone(page, trigger, /PTGE/)
  await expect(chart).toContainText('80 m³')
  await control({revokeZone: ptge})
  await page.locator('#withdrawn-year').selectOption('2025')
  await expect(trigger.getByText('Gironde', {exact: true})).toBeVisible()
  await trigger.click()
  await expect(page.getByRole('listbox')).toBeVisible()
  await expect(page.getByRole('option', {name: /PTGE/})).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(chart).toContainText('10 m³')
  await expect(page.getByText('10 points de prélèvement', {exact: true})).toBeVisible()
})

test('un ancien lien agent conserve ses filtres statistiques et rouvre le mandat par défaut', async ({page, context}) => {
  const {trigger, requests} = await openDashboard(page, context, 'INSTRUCTOR')
  const currentReads = (await requests(true)).length
  await page.goto(`${frontUrl}/tableau-de-bord?zones=DEP-47#dashboard?zones=SAGE-DROPT&zoneId=${ptge}&periodType=month&period=2026-08&year=2025&waterBodyType=SOUTERRAIN&flowPeriod=month`)
  await expect(trigger.getByText('Gironde', {exact: true})).toBeVisible()
  await expect(page.locator('#withdrawn-year')).toHaveValue('2025')
  await expect(page.locator('#dashboard-declaration-period')).toHaveValue('2026-08')
  await expect.poll(() => new URL(page.url()).searchParams.get('waterBodyTypes')).toBe('SOUTERRAIN')
  const location = new URL(page.url())
  expect(location.searchParams.has('zones')).toBe(false)
  expect(location.searchParams.has('zoneId')).toBe(false)
  expect(location.hash).toBe('#dashboard?flowPeriod=month')
  const reads = (await requests(true)).slice(currentReads)
  expect(reads.filter(item => item.parameters.zoneId).every(item => item.parameters.zoneId === dep33)).toBe(true)
  expect(reads.every(item => !item.parameters.zones)).toBe(true)
  expect(reads.filter(item => item.pathname === '/api/dashboard/territory').at(-1).parameters).toMatchObject({
    zoneId: dep33, period: '2026-08', year: '2025', waterBodyTypes: 'SOUTERRAIN'
  })
  await page.reload()
  await expect(trigger.getByText('Gironde', {exact: true})).toBeVisible()
  await expect(page.locator('#withdrawn-year')).toHaveValue('2025')
})

test('les valeurs des deux graphiques sont accessibles sans déplier de tableau', async ({page, context}) => {
  await openDashboard(page, context, 'INSTRUCTOR', {origins: true})
  const comparison = page.getByRole('region', {name: 'Évolution des volumes par origine'})
  const monthly = page.getByRole('table', {name: 'Volumes prélevés par usage'})
  await expect(monthly).toContainText('Mois')
  await expect(comparison.getByRole('table', {name: 'Volumes par origine'})).toContainText('100')
  await expect(comparison.locator('summary')).toHaveCount(0)
  await expect(monthly.locator('xpath=ancestor::details')).toHaveCount(0)
})

for (const role of ['INSTRUCTOR', 'DECLARANT']) {
  test(`${role} compare les origines et distingue les prélèvements des rejets`, async ({page, context}) => {
    const {trigger} = await openDashboard(page, context, role, {origins: true})
    const origin = page.getByRole('combobox', {name: 'Origine du prélèvement', exact: true})
    const withdrawalCard = page.locator('section').filter({has: page.getByRole('heading', {name: 'Volumes prélevés par usage', exact: true})}).last()
    const year = withdrawalCard.getByRole('combobox', {name: 'Année', exact: true})
    const returnCard = page.locator('section').filter({has: page.getByRole('heading', {name: 'Volumes rejetés par usage', exact: true})}).last()
    const returnYear = returnCard.getByRole('combobox', {name: 'Année', exact: true})
    await expect(returnYear).toHaveValue('2025')
    await expect(year).toHaveValue('2025')
    await expect(origin).toHaveValue('COURS_EAU')
    await expect(origin.getByRole('option', {name: 'Nappe', exact: true})).toHaveCount(1)
    await expect(origin.getByRole('option', {name: 'Origine non renseignée'})).toHaveCount(1)

    const group = page.getByRole('group', {name: 'Origines à afficher'})
    const river = group.getByRole('checkbox', {name: 'Cours d’eau', exact: true})
    const lake = group.getByRole('checkbox', {name: 'Plan d’eau', exact: true})
    await expect(river).toBeChecked()
    await expect(lake).toBeChecked()
    const table = page.getByRole('table', {name: /Volumes par origine/i})
    await expect(table).toContainText('100')
    await expect(table).toContainText('80')
    const figure = page.getByRole('figure', {name: 'Évolution des volumes par origine'})
    await group.scrollIntoViewIfNeeded()
    await expect(figure.locator('.MuiLineChart-mark[data-series="PLAN_EAU__plain"][data-index="0"]')).toBeVisible()
    await expect(table.getByRole('columnheader', {name: /total/i})).toHaveCount(0)
    await origin.selectOption('PLAN_EAU')
    await expect(origin).toHaveValue('PLAN_EAU')
    await expect(river).toBeChecked()
    await expect(page.getByRole('radio', {name: /^(Rejets|Prélèvements)$/})).toHaveCount(0)
    const returns = page.getByRole('table', {name: 'Volumes rejetés par usage', exact: true})
    const withdrawals = page.getByRole('table', {name: 'Volumes prélevés par usage', exact: true})
    await expect(returns).toContainText('25')
    await expect(withdrawals).toContainText('80')
    const returnOrigin = page.getByLabel('Origine du rejet', {exact: true})
    await returnOrigin.selectOption('NAPPE')
    await expect(returnOrigin).toHaveValue('NAPPE')
    await expect(origin).toHaveValue('PLAN_EAU')
    await expect(table).toContainText('100')
    const end = page.getByRole('slider', {name: 'Fin de la période'})
    await end.press('Home')
    await expect(page.getByText(/Le détail journalier est indisponible/)).toBeVisible()
    for (const checkbox of await group.getByRole('checkbox').all()) {
      await checkbox.uncheck()
    }
    await expect(page.getByText('Sélectionnez au moins une origine du prélèvement.', {exact: true})).toBeVisible()
    await river.check()
    await expect(page.getByText('Volumes journaliers.', {exact: true})).toBeVisible()
    await expect(figure.locator('.MuiLineChart-mark[data-series="COURS_EAU__plain"][data-index="0"]')).toBeVisible()
    await expect(table.getByRole('cell', {name: /^0(?:\s*m³)?$/})).toHaveCount(1)
    await returnYear.selectOption('2024')
    await expect(year).toHaveValue('2024')
    await expect(returnYear).toHaveValue('2024')
    await expect(withdrawals).toContainText('50')
    await expect(returns).toContainText('12,5')
    if (role === 'INSTRUCTOR') {
      await chooseZone(page, trigger, /Lot-et-Garonne/)
      await expect(origin).toHaveValue('DRAIN')
      await expect(origin.getByRole('option', {name: 'Plan d’eau'})).toHaveCount(0)
      await expect(year.getByRole('option', {name: '2023'})).toHaveCount(1)
      await expect(returns).toHaveCount(0)
      await year.selectOption('2023')
      await expect(returns).toContainText('25')
      await expect(withdrawals).toHaveCount(0)
      await expect(year).toHaveValue('2023')
      await expect(returnYear).toHaveValue('2023')
    }
  })
}

test('les courbes changent de territoire sans modifier le tableau de bord et ses autres graphiques', async ({page, context}) => {
  const {trigger, requests} = await openDashboard(page, context, 'INSTRUCTOR', {origins: true})
  const select = page.getByLabel('Territoire des courbes')
  await select.scrollIntoViewIfNeeded()
  await expect(select).toHaveValue(dep33)
  const histogram = page.getByLabel('Origine du prélèvement', {exact: true})
  await expect(histogram).toHaveValue('COURS_EAU')
  await expect(page.getByLabel('Origine du rejet', {exact: true})).toHaveValue('PLAN_EAU')
  const baseline = (await requests()).length
  await select.selectOption('00000000-0000-4000-8000-000000000047')
  await expect(page.getByRole('checkbox', {name: 'Drain', exact: true})).toBeChecked()
  await expect(trigger).toContainText('Gironde')
  await expect(histogram).toHaveValue('COURS_EAU')
  expect((await requests()).length).toBe(baseline)
})

test('le taux distingue les points déclarés et ouvre la liste de la période sélectionnée', async ({page, context}) => {
  await openDashboard(page, context, 'INSTRUCTOR')
  const section = page.getByRole('heading', {name: 'Prélèvements enregistrés sur PE'}).locator('..').locator('..')
  await expect(section.getByText('20 %', {exact: true}).first()).toBeVisible()
  await expect(section).toContainText('des points de prélèvement ont été déclarés')
  await expect(section).toContainText('2 points sur 10')
  await expect(section).toContainText('8 points sans déclaration')
  await section.getByRole('link', {name: 'Voir les 8 points sans déclaration'}).click()
  await expect(page.getByRole('heading', {name: 'Points de prélèvement sans déclaration'})).toBeVisible()
  await expect(page).toHaveURL(/zoneId=00000000-0000-4000-8000-000000000033/)
  await expect(page.getByText('Département · Gironde · Septembre 2026')).toBeVisible()
  await expect(page.getByRole('link', {name: 'Point synthétique 8', exact: true})).toBeVisible()
  const table = page.getByRole('table', {name: 'Points de prélèvement sans déclaration', exact: true})
  await expect(table.getByRole('link', {name: 'Point synthétique 2', exact: true})).toHaveCount(0)
  await expect(table.getByText('Point synthétique 2', {exact: true})).toBeVisible()
  const firstUsageCell = table.getByRole('row').filter({has: page.getByRole('link', {name: 'Point synthétique 1', exact: true})}).getByRole('cell').last()
  for (const [label, color] of [['Irrigation', 'rgb(46, 125, 50)'], ['Eau potable', 'rgb(29, 112, 184)']]) {
    const chip = firstUsageCell.getByTitle(label, {exact: true})
    await expect(chip).toBeVisible()
    await expect(chip.locator('[aria-hidden="true"]')).toHaveCSS('background-color', color)
  }
  const query = page.getByRole('searchbox', {name: /Rechercher un point/})
  const usage = page.getByRole('combobox', {name: 'Usage', exact: true})
  await query.fill('ex-102')
  await usage.selectOption({label: 'Irrigation'})
  await page.getByRole('button', {name: 'Rechercher', exact: true}).click()
  await expect(table.getByRole('link')).toHaveCount(1)
  await expect(table.getByText('Verger du Levant', {exact: true})).toBeVisible()
  await expect(table.getByText('Ferme des Prés', {exact: true})).toBeVisible()
  const point = table.getByRole('link', {name: 'Point synthétique 1', exact: true})
  await expect(point).toHaveAttribute('href', /returnTo=/)
  await point.click()
  await page.getByRole('link', {name: /Retour aux points sans déclaration/}).click()
  await expect(query).toHaveValue('ex-102')
  await expect(usage).toHaveValue('81111111-1111-4111-8111-111111111111')
  await expect(table.getByRole('link')).toHaveCount(1)
  await page.getByRole('combobox', {name: 'Mois', exact: true}).selectOption('08')
  await page.getByRole('button', {name: 'Rechercher', exact: true}).click()
  await expect(page.getByText('Département · Gironde · Août 2026')).toBeVisible()
  expect(Object.fromEntries(new URL(page.url()).searchParams)).toMatchObject({
    q: 'ex-102', usageId: '81111111-1111-4111-8111-111111111111', period: '2026-08'
  })
  await expect(table.getByRole('link')).toHaveCount(1)
  await query.fill('Introuvable')
  await query.press('Enter')
  await expect(page.getByText('Aucun point ne correspond à ces filtres.')).toBeVisible()
  await page.getByRole('button', {name: 'Effacer la recherche et l’usage'}).click()
  await expect(table.getByRole('link', {name: 'Point synthétique 8', exact: true})).toBeVisible()
})

test('les agrégats collectifs d’un déclarant ne proposent pas la liste des points tiers', async ({page, context}) => {
  await openDashboard(page, context, 'DECLARANT', {origins: true})
  await expect(page.getByText('28 points sans déclaration')).toBeVisible()
  await expect(page.getByRole('link', {name: /Voir (les|le) .*sans déclaration/})).toHaveCount(0)
  await expect(page.getByLabel('Territoire des courbes').getByRole('option', {name: /Département/})).toHaveCount(0)
})

test('la pagination des points sans déclaration reste dans la période et le territoire choisis', async ({page, context}) => {
  await openDashboard(page, context, 'INSTRUCTOR')
  const url = new URL('/tableau-de-bord/points-sans-declaration', frontUrl)
  url.search = new URLSearchParams({zoneId: '00000000-0000-4000-8000-000000000101', periodType: 'week', period: '2026-W38'})
  await page.goto(url.toString())
  const rows = page.getByRole('table', {name: 'Points de prélèvement sans déclaration', exact: true}).locator('tbody > tr')
  await expect(page.getByText('SAGE · Dropt · Semaine 38')).toBeVisible()
  await expect(rows).toHaveCount(25)
  await page.getByRole('navigation', {name: 'Pagination des points', exact: true}).getByRole('button', {name: 'Suivant'}).click()
  await expect(rows).toHaveCount(3)
  await expect(page.getByText('26-28 sur 28 points')).toBeVisible()
  const returnTo = new URL(await rows.first().getByRole('link').getAttribute('href'), frontUrl).searchParams.get('returnTo')
  expect(new URL(returnTo, frontUrl).searchParams.get('page')).toBe('2')
  await page.getByLabel('Par page').selectOption('50')
  await expect(rows).toHaveCount(28)
  await expect(page).toHaveURL(/pageSize=50/)
  await expect(page.getByText('SAGE · Dropt · Semaine 38')).toBeVisible()
  await page.getByRole('combobox', {name: 'Semaine', exact: true}).selectOption('39')
  await page.getByRole('button', {name: 'Rechercher', exact: true}).click()
  await expect(page.getByText('SAGE · Dropt · Semaine 39')).toBeVisible()
  expect(Object.fromEntries(new URL(page.url()).searchParams)).toMatchObject({periodType: 'week', period: '2026-W39', pageSize: '50'})
})

test('changer de mois depuis une page de résultats conserve les filtres et accepte un mois sans déclaration', async ({page, context}) => {
  await openDashboard(page, context, 'INSTRUCTOR')
  const url = new URL('/tableau-de-bord/points-sans-declaration', frontUrl)
  const zoneId = '00000000-0000-4000-8000-000000000101'
  url.search = new URLSearchParams({zoneId, periodType: 'month', period: '2026-09', page: '2', pageSize: '25', q: 'synthétique'})
  await page.goto(url.toString())
  const table = page.getByRole('table', {name: 'Points de prélèvement sans déclaration'})
  await expect(table.locator('tbody > tr')).toHaveCount(3)
  await page.getByLabel('Année', {exact: true}).fill('2025')
  await page.getByRole('combobox', {name: 'Mois', exact: true}).selectOption('11')
  await expect(page).toHaveURL(url.toString())
  await page.getByRole('button', {name: 'Rechercher', exact: true}).click()
  await expect(page.getByText('SAGE · Dropt · Novembre 2025')).toBeVisible()
  await expect(page.getByText('1-25 sur 30 points')).toBeVisible()
  const params = new URL(page.url()).searchParams
  expect(Object.fromEntries(params)).toMatchObject({zoneId, periodType: 'month', period: '2025-11', page: '1', pageSize: '25', q: 'synthétique'})
  const point = table.getByRole('link', {name: 'Point synthétique 1', exact: true})
  await point.click()
  await page.getByRole('link', {name: /Retour aux points sans déclaration/}).click()
  await expect(page.getByLabel('Année', {exact: true})).toHaveValue('2025')
  await expect(page.getByRole('combobox', {name: 'Mois', exact: true})).toHaveValue('11')
  await expect(page.getByRole('searchbox', {name: /Rechercher un point/})).toHaveValue('synthétique')

  const withoutMatches = new URL(page.url())
  withoutMatches.searchParams.set('usageId', '81111111-1111-4111-8111-111111110999')
  await page.goto(withoutMatches.toString())
  const usage = page.getByRole('combobox', {name: 'Usage', exact: true})
  await expect(usage.locator('option:checked')).toContainText('aucun point sans déclaration')
  await page.getByRole('button', {name: 'Effacer la recherche et l’usage'}).click()
  await expect(page.getByText('1-25 sur 30 points')).toBeVisible()
  expect(new URL(page.url()).searchParams.get('period')).toBe('2025-11')
})
