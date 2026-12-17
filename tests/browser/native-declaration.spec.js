import {randomUUID} from 'node:crypto'
import {test, expect} from '@playwright/test'
import {encode} from 'next-auth/jwt'
import {nativeIds, nativeReadingScenarios} from '../../.github/scripts/native-declaration-fixtures.mjs'

const frontUrl = 'https://127.0.0.1:3443'
test.use({ignoreHTTPSErrors: true})
test.beforeEach(async ({page}) => {
  await page.route('**/*', route => [frontUrl, 'http://127.0.0.1:3417'].includes(new URL(route.request().url()).origin) ? route.continue() : route.abort())
})

async function authenticate(context, role, scenario = '') {
  const apiToken = `browser-test-native-declaration-${role}-${scenario}-${randomUUID()}`
  const token = await encode({secret: 'browser-tests-only-never-a-real-secret', token: {sub: 'synthetic-user', token: apiToken, role,
    permissions: ['declaration.list', 'declaration.read'], apiExpiresAt: new Date(Date.now() + 3600000).toISOString(), infoRefreshedAt: Date.now(), userInfo: {id: 'synthetic-user', email: 'native@example.test'}}, maxAge: 3600})
  await context.addCookies(['next-auth.session-token', '__Secure-next-auth.session-token'].map(name => ({name, value: token, url: frontUrl, httpOnly: true, secure: true, sameSite: 'Lax'})))
  return apiToken
}

const declaredPoints = page => page.getByRole('heading', {name: 'Données déclarées', exact: true})
  .locator('xpath=ancestor::section[1]').getByRole('article')
const readRequests = async (request, token) => (await request.get('http://127.0.0.1:3431/api/__native-values-requests', {
  headers: {Authorization: `Bearer ${token}`}
})).json()

test('le suivi détaillé présente les volumes en barres et les températures en courbe à la demande', async ({page, context, request}) => {
  const apiToken = await authenticate(context, 'INSTRUCTOR', 'detailed')
  await page.goto(frontUrl + '/declarations/' + nativeIds.source)
  const point = declaredPoints(page)
  await expect(point).toContainText('Fichier source')
  await expect(point).toHaveCount(1)
  await expect(point).toContainText('Suivi.xlsx')
  const parameters = page.getByRole('list', {name: 'Paramètres déclarés'}).getByRole('listitem')
  await expect(parameters).toHaveCount(2)
  await expect(parameters).toHaveText(['Volume prélevé (m³)', 'Température (°C)'])
  await expect(point.getByText('Voir les valeurs', {exact: true})).toHaveCount(0)
  await expect(point.getByText('Afficher les mesures en tableau')).toHaveCount(0)
  await expect(point.getByRole('button', {name: 'Graphique'})).toHaveCount(2)
  await page.getByText('Paramètres sans mesure (1)').click()
  await expect(page.getByText('Relève terrain mensuelle')).toBeVisible()
  expect(await readRequests(request, apiToken)).toEqual([])
  await point.getByRole('button', {name: 'Graphique'}).first().click()
  await expect(point.locator('figure .MuiBarChart-element')).toHaveCount(2)
  await expect(point.locator('figure .MuiLineChart-line')).toHaveCount(0)
  expect(await readRequests(request, apiToken)).toEqual([{view: 'chart'}])
  await point.getByText('Afficher les mesures en tableau').click()
  const table = point.getByRole('table', {name: 'Dates et heures de La Réunion'})
  await expect(table.getByRole('columnheader', {name: 'Fin de période (exclue)', exact: true})).toBeVisible()
  const first = table.locator('tbody tr').first()
  await expect(first.getByRole('cell', {name: '01/01/2026 00:00:00', exact: true})).toBeVisible()
  await expect(first.getByRole('cell', {name: '01/02/2026 00:00:00', exact: true})).toBeVisible()
  await expect(first.getByRole('cell', {name: '0,1', exact: true})).toBeVisible()
  await point.getByRole('button', {name: 'Graphique'}).last().click()
  await expect(point.locator('figure .MuiLineChart-line')).toBeVisible()
  await expect(point.locator('figure .MuiBarChart-element')).toHaveCount(0)
  const marker = point.getByRole('button', {name: /Remarque du fichier/})
  await expect(marker).toHaveCount(1)
  await marker.focus()
  await expect(page.getByRole('tooltip')).toContainText('Mesure originale')
  await expect(page.getByRole('tooltip')).toContainText('51 relevés')
  await marker.press('Escape')
  await expect(page.getByRole('tooltip').filter({hasText: 'Mesure originale'})).toHaveCount(0)
  await expect(table).toHaveCount(0)
  expect(await readRequests(request, apiToken)).toEqual([{view: 'chart'}, {limit: '50'}, {view: 'chart'}])
})

test('une série sans mesure ne propose ni graphique ni tableau', async ({page, context, request}) => {
  const token = await authenticate(context, 'INSTRUCTOR', 'no-values')
  await page.goto(frontUrl + '/declarations/' + nativeIds.source)
  const point = declaredPoints(page)
  await expect(point).toContainText('Température')
  await expect(point.getByRole('button', {name: 'Graphique'})).toHaveCount(0)
  await expect(point.getByText('Afficher les mesures en tableau')).toHaveCount(0)
  expect(await readRequests(request, token)).toEqual([])
})

test('un fichier de volumes par période utilise les valeurs déjà présentes', async ({page, context, request}) => {
  const token = await authenticate(context, 'INSTRUCTOR', 'periods')
  await page.goto(frontUrl + '/declarations/' + nativeIds.source)
  const point = declaredPoints(page)
  await expect(point).toHaveCount(1)
  await expect(point).toContainText('Périodes.xlsx')
  await point.getByRole('button', {name: 'Graphique'}).click()
  await expect(point.locator('rect[data-volume]')).toHaveCount(2)
  await expect(point.locator('rect[data-volume="0"]')).toBeVisible()
  await expect(point.locator('figure svg')).toContainText(/janv/)
  const scale = point.locator('figure .MuiChartsAxis-directionY')
  await expect(scale).toContainText('800 000')
  await expect(scale).not.toContainText(/…|\.{3}/)
  const chart = point.getByRole('group', {name: /Volumes par période/})
  await chart.focus()
  await expect(chart.getByRole('status')).toContainText('0 m³')
  await chart.press('ArrowRight')
  await expect(chart.getByRole('status')).toContainText('925 000,3 m³')
  await expect(point.getByRole('table')).toHaveCount(0)
  await point.getByText('Afficher les mesures en tableau').click()
  const table = point.getByRole('table')
  await expect(table.locator('tbody tr')).toHaveCount(2)
  await expect(table.getByRole('cell', {name: '0', exact: true})).toBeVisible()
  await expect(table.getByRole('cell', {name: '925 000,3', exact: true})).toBeVisible()
  expect(await readRequests(request, token)).toEqual([])
})

for (const historical of [true, false]) {
  test(`ADMIN ${historical ? 'ne peut pas rejouer un dossier DN historique' : 'peut toujours rejouer un fichier PE ordinaire'}`, async ({page, context}) => {
    await authenticate(context, 'ADMIN', historical ? 'historical-replay' : 'ordinary-replay')
    await page.goto(`${frontUrl}/declarations/${nativeIds.source}`)
    await expect(page.getByRole('heading', {name: 'Données déclarées', exact: true})).toBeVisible()
    await expect(page.getByRole('button', {name: /Supprimer/})).toHaveCount(0)
    await expect(page.getByRole('link', {name: /Modifier la déclaration/})).toHaveCount(0)
    await expect(page.getByRole('button', {name: 'Rejouer', exact: true})).toHaveCount(historical ? 0 : 1)
  })
}

test('le graphique attend les gestionnaires React et le tableau attend son ouverture', async ({page, context, request}) => {
  const token = await authenticate(context, 'INSTRUCTOR')
  let releaseScripts
  const scriptsReady = new Promise(resolve => { releaseScripts = resolve })
  await page.route(`${frontUrl}/_next/static/**`, async route => {
    if (route.request().resourceType() === 'script') await scriptsReady
    await route.fallback()
  })
  const point = declaredPoints(page)
  const chart = point.getByRole('button', {name: 'Graphique'})
  const values = point.getByText('Afficher les mesures en tableau')
  try {
    await page.goto(`${frontUrl}/declarations/${nativeIds.source}`, {waitUntil: 'commit'})
    await expect(chart).toBeVisible()
    await expect(chart).toBeDisabled()
    await expect(values).toHaveCount(0)
    expect(await readRequests(request, token)).toEqual([])
  } finally {
    releaseScripts()
  }

  await expect(chart).toBeEnabled()
  await chart.click()
  await expect(point.locator('figure .MuiLineChart-line')).toBeVisible()
  await expect(values).toHaveAttribute('aria-disabled', 'false')
  expect(await readRequests(request, token)).toEqual([{view: 'chart'}])
  await values.click()
  await expect(point.getByRole('cell', {name: '01/01/2026 04:01:23', exact: true})).toBeVisible()
})

for (const role of ['INSTRUCTOR', 'DECLARANT']) {
  test(`${role} voit un avertissement regroupé pour un point reconnu sans exploitation couvrant la période`, async ({page, context}) => {
    await authenticate(context, role, 'association-warning')
    const path = role === 'DECLARANT' ? `/mes-declarations/${nativeIds.declaration}` : `/declarations/${nativeIds.source}`
    await page.goto(frontUrl + path)
    await expect(page.getByRole('heading', {name: 'Points reconnus, données à vérifier', exact: true})).toHaveCount(1)
    await expect(page.getByText('aucune exploitation ne couvre toute la période déclarée.', {exact: false})).toHaveCount(1)
    await expect(page.getByText('elles sont exclues du calcul pour éviter les doubles comptes.', {exact: false})).toHaveCount(1)
    await expect(page.getByRole('heading', {name: 'Instruction des données'})).toHaveCount(0)
    await expect(page.getByRole('button', {name: /Associer/})).toHaveCount(0)
    await expect(declaredPoints(page)).toContainText('0 m³')
    await expect(declaredPoints(page)).toContainText('01/01/2026 – 31/01/2026')
    const badge = declaredPoints(page).getByRole('button', {name: 'Écartée'})
    await badge.focus()
    await expect(page.getByRole('tooltip')).toContainText('pour éviter de les compter deux fois')
    await badge.press('Escape')
    await expect(page.getByRole('tooltip')).toHaveCount(0)
  })

  test(`${role} consulte les valeurs natives paginées dans la déclaration existante`, async ({page, context, request}, testInfo) => {
    const apiToken = await authenticate(context, role)
    const path = role === 'DECLARANT' ? `/mes-declarations/${nativeIds.declaration}` : `/declarations/${nativeIds.source}`
    await page.goto(frontUrl + path)
    await expect(page.getByRole('heading', {name: 'Données déclarées', exact: true})).toBeVisible()
    await expect(page.getByRole('heading', {name: 'Instruction des données'})).toHaveCount(0)
    const point = declaredPoints(page)
    await expect(point).toHaveCount(1)
    await expect(point).toContainText('0 m³')
    await expect(point).toContainText('01/01/2026 – 31/01/2026')
    await expect(point).toContainText('Volume du mois')
    await expect(point.getByRole('button', {name: 'Graphique'})).toHaveCount(1)
    await expect(point.getByText('Afficher les mesures en tableau')).toHaveCount(0)
    expect(await readRequests(request, apiToken)).toEqual([])
    await point.getByRole('button', {name: 'Graphique'}).click()
    await expect(point.locator('figure .MuiLineChart-line')).toBeVisible()
    await point.getByText('Afficher les mesures en tableau').click()
    const table = point.getByRole('table')
    await expect(table.locator('tbody tr')).toHaveCount(50)
    await expect(table.getByRole('cell', {name: '01/01/2026 04:01:23', exact: true})).toBeVisible()
    const next = point.getByRole('button', {name: 'Suivant', exact: true})
    await next.click()
    await expect(table.locator('tbody tr')).toHaveCount(1)
    await expect(table.getByRole('cell', {name: '999', exact: true})).toBeVisible()
    await expect(next).toBeDisabled()
    expect(await readRequests(request, apiToken)).toEqual([{view: 'chart'}, {limit: '50'}, {limit: '50', cursor: 'last-49'}])
    await page.getByRole('heading', {name: 'Données déclarées', exact: true}).scrollIntoViewIfNeeded()
    await page.screenshot({path: testInfo.outputPath('native-values.png'), fullPage: true})
    if (role === 'INSTRUCTOR') {
      await page.goto(frontUrl + '/declarations')
      await expect(page.getByLabel('Instruction', {exact: true})).toHaveCount(0)
      await expect(page.getByLabel('Provenance', {exact: true})).toHaveCount(0)
      await expect(page.getByRole('link', {name: /rattacher ou à reprendre/})).toHaveCount(0)
    }
  })
}

for (const missingPoint of [false, true]) {
  test(`un agent sans droit de rapprochement voit le point sur la carte${missingPoint ? ' même si une autre ligne reste sans point' : ''}`, async ({page, context, request}, testInfo) => {
    const apiToken = await authenticate(context, 'INSTRUCTOR', `readonly-map-${missingPoint ? 'missing-point' : 'associated'}`)
    const mapTile = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGN49+kXAAWsAttzkl10AAAAAElFTkSuQmCC', 'base64')
    await page.route(url => url.hostname === 'data.geopf.fr', route => route.fulfill({contentType: 'image/png', body: mapTile}))
    await page.goto(`${frontUrl}/declarations/${nativeIds.source}`)
    await expect(page.getByRole('heading', {name: 'Fichiers (2)', exact: true})).toBeVisible()
    await expect(page.getByText('Dépôt synthétique Dossier DN n°12345')).toBeVisible()
    await expect(page.getByText('Pompe arrêtée le 12 janvier')).toBeVisible()
    await expect(page.getByText('Volume confirmé')).toBeVisible()
    const lines = page.locator('[data-chunk-list-item]')
    await expect(lines).toHaveCount(2)
    await expect(lines.first()).toHaveAccessibleName(/Forage synthétique — Volume prélevé \(m³\)/)
    await expect(lines.first()).toContainText('123,5 m³ prélevés')
    await expect(lines.first()).toContainText('Suivi commun avec 12 | Source partagée')
    await expect(lines.first()).not.toContainText('Associé à Forage synthétique')
    await expect(lines.last()).toContainText('Température (°C)')
    await expect(lines.last()).toContainText('Moyenne 18,5 °C · Min. 0 °C · Max. 23 °C')
    await expect(lines.last()).not.toContainText('Suivi commun')
    if (missingPoint) await expect(lines.last()).not.toContainText('Associé à')
    const canvas = page.locator('.declaration-reconciliation-map-shell .maplibregl-canvas')
    await expect(canvas).toBeVisible({timeout: 20_000})
    await expect(page.getByText('Aucun point associé géolocalisé.', {exact: true})).toHaveCount(0)
    await expect(page.getByRole('button', {name: /Associer|Modifier les associations/})).toHaveCount(0)
    await expect(async () => {
      const box = await canvas.boundingBox()
      await canvas.click({position: {x: box.width / 2, y: box.height / 2}})
      await expect(page.locator('.maplibregl-popup').getByText('Forage synthétique', {exact: true})).toBeVisible({timeout: 300})
    }).toPass({timeout: 20_000})
    await expect(page.locator('.maplibregl-popup').getByRole('button', {name: /Associer|Remplacer/})).toHaveCount(0)
    const popupBox = await page.locator('.maplibregl-popup').boundingBox()
    expect(popupBox.x).toBeGreaterThanOrEqual(0)
    expect(popupBox.x + popupBox.width).toBeLessThanOrEqual(page.viewportSize().width)
    const mapRequests = await request.get('http://127.0.0.1:3431/api/__native-map-requests', {headers: {Authorization: `Bearer ${apiToken}`}})
    expect(await mapRequests.json()).toEqual([])
    await canvas.screenshot({path: testInfo.outputPath('readonly-declaration-map.png')})
  })
}

for (const scenario of nativeReadingScenarios) {
  test(`l’index unique affiche directement l’heure réelle de La Réunion (${scenario.name})`, async ({page, context, request}) => {
    const token = await authenticate(context, 'INSTRUCTOR', `reading-${scenario.name}`)
    await page.goto(`${frontUrl}/declarations/${nativeIds.source}`)
    const point = declaredPoints(page)
    await expect(point).toContainText(scenario.exactLabel)
    await expect(point).toContainText('1 234 m³')
    await expect(point.getByRole('button', {name: 'Graphique'})).toHaveCount(0)
    await expect(point.getByText('Afficher les mesures en tableau')).toHaveCount(0)
    expect(await readRequests(request, token)).toEqual([])
  })
}

test('un agent ajoute une note, vérifie puis rétablit le statut à clarifier', async ({page, context}) => {
  await authenticate(context, 'INSTRUCTOR', 'verification-agent')
  await page.goto(`${frontUrl}/declarations/${nativeIds.source}`)
  const panel = page.getByRole('region', {name: 'Vérification de la déclaration'})
  await expect(page.locator('.fr-badge').filter({hasText: 'À clarifier'})).toBeVisible()
  await expect(panel).toContainText('Agent synthétique')
  await expect(panel.getByRole('button', {name: 'Vérifier la déclaration'})).toBeEnabled()
  await panel.getByText('Ajouter une note interne').press('Enter')
  await panel.getByRole('textbox').fill('Note confidentielle')
  await panel.getByRole('button', {name: 'Enregistrer la note seule'}).click()
  await expect(panel.getByText(/Historique des vérifications/)).toContainText('(2)')
  await panel.getByRole('button', {name: 'Vérifier la déclaration'}).click()
  await expect(page.locator('.fr-badge').filter({hasText: 'Vérifié'})).toBeVisible()
  await expect(panel).toContainText('Agent PE')
  await panel.getByRole('button', {name: 'Annuler la vérification'}).click()
  await expect(page.locator('.fr-badge').filter({hasText: 'À clarifier'})).toBeVisible()
  await panel.getByText(/Historique des vérifications/).click()
  await expect(panel.getByText('Note confidentielle')).toBeVisible()
  await expect(panel.getByText(/Historique des vérifications/)).toContainText('(4)')
})

for (const role of ['INSTRUCTOR', 'DECLARANT']) {
  test(`${role} peut lire le statut et les alertes d’un dossier vide sans droit de vérification`, async ({page, context}) => {
    await authenticate(context, role, 'verification-empty-observer')
    await page.goto(frontUrl + (role === 'INSTRUCTOR' ? `/declarations/${nativeIds.source}` : `/mes-declarations/${nativeIds.declaration}`))
    await expect(page.locator('.fr-badge').filter({hasText: 'À clarifier'})).toBeVisible()
    await expect(page.getByText('Aucune mesure exploitable')).toBeVisible()
    await expect(page.getByText('Points à associer', {exact: true})).toHaveCount(0)
    await expect(page.getByRole('button', {name: 'Vérifier la déclaration'})).toHaveCount(0)
    await expect(page.getByText('Ajouter une note interne')).toHaveCount(0)
    await expect(page.getByText('152 erreurs', {exact: true})).toBeVisible()
    await expect(page.getByText('18 avertissements', {exact: true})).toBeVisible()
    await page.getByText('Voir le détail', {exact: true}).click()
    await expect(page.getByText(/152 occurrences · Seule la première est détaillée/)).toBeVisible()
    await expect(page.getByText(/première indiquée/)).toHaveCount(0)
    await expect(page.getByText('Cellule B7', {exact: true})).toBeVisible()
    await expect(page.getByText('Cellule B6', {exact: true})).toBeVisible()
    if (role === 'DECLARANT') {
      await expect(page.getByText(/Agent synthétique/)).toHaveCount(0)
      await expect(page.getByText(/Historique des vérifications/)).toHaveCount(0)
    }
  })
}

test('le filtre de vérification attend la confirmation et actualise la liste des agents', async ({page, context}) => {
  await authenticate(context, 'INSTRUCTOR', 'verification-agent')
  await page.goto(frontUrl + '/declarations')
  const filter = page.getByRole('button', {name: 'Statut de vérification'})
  await expect(page.locator('.fr-badge').filter({hasText: 'À clarifier'})).toBeVisible()
  await filter.click()
  await page.getByRole('option', {name: 'Non vérifié', exact: true}).click()
  await page.getByRole('button', {name: 'Annuler', exact: true}).click()
  await expect(page).toHaveURL(frontUrl + '/declarations')
  await filter.click()
  await page.getByRole('option', {name: 'Non vérifié', exact: true}).click()
  await page.getByRole('option', {name: 'Vérifié', exact: true}).click()
  await page.getByRole('button', {name: 'Appliquer', exact: true}).click()
  await expect(page).toHaveURL(/verificationStatuses=NON_VERIFIE%2CVERIFIE/)
  await expect(page.getByText('Aucune déclaration ne correspond à ces paramètres')).toBeVisible()
  await page.getByRole('button', {name: 'Réinitialiser'}).click()
  await expect(page.locator('.fr-badge').filter({hasText: 'À clarifier'})).toBeVisible()
})

for (const role of ['INSTRUCTOR', 'DECLARANT']) {
  test(`${role} ne voit aucun badge après le retour à non vérifié`, async ({page, context}) => {
    await authenticate(context, role, 'reset')
    await page.goto(frontUrl + (role === 'INSTRUCTOR' ? `/declarations/${nativeIds.source}` : `/mes-declarations/${nativeIds.declaration}`))
    await expect(page.getByRole('heading', {name: 'Données déclarées'})).toBeVisible()
    await expect(page.locator('.fr-badge').filter({hasText: /vérifié|clarifier/i})).toHaveCount(0)
    await expect(page.getByText('Données non vérifiées', {exact: true})).toHaveCount(role === 'INSTRUCTOR' ? 1 : 0)
    await expect(page.getByText(/Vérification à refaire après correction/).filter({visible: true})).toHaveCount(role === 'INSTRUCTOR' ? 1 : 0)
  })
}
