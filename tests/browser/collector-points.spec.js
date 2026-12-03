import {randomUUID} from 'node:crypto'
import {test, expect} from '@playwright/test'
import {encode} from 'next-auth/jwt'
import {collectorPointIds as ids} from '../../.github/scripts/collector-point-fixtures.mjs'
import {usageIds} from '../../.github/scripts/exploitation-usages-fixtures.mjs'

const frontUrl = 'https://127.0.0.1:3443'
test.use({ignoreHTTPSErrors: true})
test.beforeEach(async ({page}) => {
  await page.route('**/*', route => [frontUrl, 'http://127.0.0.1:3417'].includes(new URL(route.request().url()).origin)
    ? route.continue() : route.abort())
})
async function authenticate(context, scenario = 'enabled') {
  const apiToken = `browser-test-collector-points-${scenario}-${randomUUID()}`
  const admin = scenario.startsWith('admin')
  const agent = admin || scenario === 'readonly'
  const token = await encode({secret: 'browser-tests-only-never-a-real-secret', maxAge: 3600,
    token: {sub: agent ? ids.preleveur : ids.collector, token: apiToken,
      role: admin ? 'ADMIN' : scenario === 'readonly' ? 'INSTRUCTOR' : 'DECLARANT', declarantRole: 'COLLECTEUR', permissions: [],
      apiExpiresAt: new Date(Date.now() + 3600000).toISOString(), infoRefreshedAt: Date.now(),
      userInfo: {id: agent ? ids.preleveur : ids.collector, email: agent ? 'agent@example.test' : 'collector@example.test',
        declarantRole: agent ? undefined : 'COLLECTEUR'}}})
  await context.addCookies(['next-auth.session-token', '__Secure-next-auth.session-token'].map(name => ({
    name, value: token, url: frontUrl, httpOnly: true, secure: true, sameSite: 'Lax'
  })))
  return apiToken
}
async function writes(context, apiToken) {
  const response = await context.request.get('http://127.0.0.1:3431/api/__collector-point-writes', {
    headers: {authorization: `Bearer ${apiToken}`}
  })
  return response.json()
}

async function setTheme(page, theme) {
  const settings = page.getByRole('button', {name: "Paramètres d'affichage", exact: true})
  await expect(settings).toHaveAttribute('data-fr-js-modal-button', 'true')
  await settings.click()
  const modal = page.locator('#fr-theme-modal')
  const label = theme === 'dark' ? 'Thème sombre' : 'Thème clair'
  await expect(modal).toBeVisible()
  await modal.getByText(label, {exact: true}).click()
  await expect(modal.getByRole('radio', {name: label, exact: true})).toBeChecked()
  await modal.getByRole('button', {name: 'Fermer', exact: true}).click()
  await expect(modal).not.toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('data-fr-theme', theme)
}

async function assertNoHorizontalOverflow(page) {
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
}

async function chooseCollectorUsage(page) {
  await page.getByRole('combobox', {name: 'Usage principal *', exact: true}).click()
  await page.getByRole('option', {name: '2A — Aspersion — 2 — Irrigation', exact: true}).click()
}

test('préleveurs : nouveau préleveur présélectionné et création sur un point existant depuis la fiche', async ({page, context}, testInfo) => {
  const token = await authenticate(context, 'multi')
  await page.goto(`${frontUrl}/preleveurs`)
  await assertNoHorizontalOverflow(page)
  await page.screenshot({path: testInfo.outputPath('preleveur-list.png'), fullPage: true})
  await page.getByRole('link', {name: 'Ajouter un préleveur', exact: true}).click()
  await expect(page.getByLabel('Un nouveau préleveur', {exact: true})).toBeChecked()
  await expect(page.getByRole('heading', {name: 'Ajouter un préleveur', exact: true})).toBeVisible()
  await page.goto(`${frontUrl}/preleveurs/${ids.preleveur}`)
  await expect(page.getByRole('link', {name: 'Modifier le préleveur', exact: true})).toBeVisible()
  await assertNoHorizontalOverflow(page)
  await page.getByRole('link', {name: 'Ajouter une exploitation', exact: true}).click()
  await page.getByLabel('Point de prélèvement', {exact: true}).selectOption(ids.point)
  await page.getByRole('link', {name: 'Continuer', exact: true}).click()
  await expect(page.getByRole('heading', {name: 'Ajouter une exploitation — Forage partagé', exact: true})).toBeVisible()
  await expect(page.getByRole('combobox', {name: 'Préleveur *', exact: true})).toHaveValue('Préleveur synthétique')
  await expect(page.getByLabel('Nom du point *', {exact: true})).toHaveCount(0)
  await assertNoHorizontalOverflow(page)
  expect(await writes(context, token)).toEqual([])
})

test('création exploitation : campagne explicite, réponse perdue et reprise exacte sans redirection', async ({page, context}) => {
  const token = await authenticate(context, 'retry')
  await page.goto(`${frontUrl}/exploitations/new?idPoint=${ids.point}&idPreleveur=${ids.preleveur}`)
  await chooseCollectorUsage(page)
  const campaign = page.getByRole('checkbox', {name: 'Ajouter à la campagne « Volumes 2026 »', exact: true})
  await expect(campaign).not.toBeChecked()
  await expect(page.getByLabel('Campagne', {exact: true})).toHaveCount(0)
  await campaign.check()
  await page.getByLabel(/^Code comptage Agence de l’eau/).fill('000RETRY')
  await page.getByRole('button', {name: 'Créer l’exploitation', exact: true}).click()
  await expect(page.getByRole('button', {name: 'Réessayer la même demande', exact: true})).toBeVisible()
  await expect(page.getByLabel(/^Code comptage Agence de l’eau/)).toBeDisabled()
  await page.getByRole('button', {name: 'Réessayer la même demande', exact: true}).click()
  await expect(page.getByText('L’exploitation a été créée.', {exact: true})).toBeVisible()
  await expect(page.getByRole('link', {name: 'Ouvrir le formulaire', exact: true})).toHaveAttribute('href', `/campagnes/${ids.campaign}/reponses/${ids.response}`)
  await expect(page.getByRole('link', {name: 'Voir le point', exact: true})).toHaveAttribute('href', `/points-prelevement/${ids.point}`)
  const requests = await writes(context, token)
  expect(requests).toHaveLength(2)
  expect(requests[1]).toEqual(requests[0])
  expect(requests[0].body).toMatchObject({preleveurId: ids.preleveur, campaignId: ids.campaign, exploitation: {countingCode: '000RETRY'}})
  expect(requests[0].body).not.toHaveProperty('point')
  await expect(page).toHaveURL(new RegExp('/exploitations/new\\?'))
})

test('plusieurs campagnes : choix requis seulement après activation de la case', async ({page, context}) => {
  const token = await authenticate(context, 'campaign-multiple')
  await page.goto(`${frontUrl}/exploitations/new?idPoint=${ids.point}&idPreleveur=${ids.preleveur}`)
  await chooseCollectorUsage(page)
  await expect(page.getByLabel('Campagne', {exact: true})).toHaveCount(0)
  await expect(page.getByRole('button', {name: 'Créer l’exploitation', exact: true})).toBeEnabled()
  await page.getByRole('checkbox', {name: 'Ajouter à une campagne', exact: true}).check()
  await expect(page.getByRole('button', {name: 'Créer l’exploitation', exact: true})).toBeDisabled()
  await page.getByLabel('Campagne', {exact: true}).selectOption(ids.secondCampaign)
  await page.getByRole('button', {name: 'Créer l’exploitation', exact: true}).click()
  await expect(page.getByRole('link', {name: 'Ouvrir le formulaire', exact: true})).toHaveAttribute('href', `/campagnes/${ids.secondCampaign}/reponses/${ids.response}`)
  expect((await writes(context, token))[0].body.campaignId).toBe(ids.secondCampaign)
})

test('campagne fermée après chargement : saisie conservée et création possible sans campagne', async ({page, context}) => {
  const token = await authenticate(context, 'campaign-closed')
  await page.goto(`${frontUrl}/exploitations/new?idPoint=${ids.point}&idPreleveur=${ids.preleveur}`)
  await chooseCollectorUsage(page)
  await page.getByRole('checkbox', {name: 'Ajouter à la campagne « Volumes 2026 »', exact: true}).check()
  await page.getByLabel(/^Code comptage Agence de l’eau/).fill('000GARDE')
  await page.getByRole('button', {name: 'Créer l’exploitation', exact: true}).click()
  await expect(page.getByText(/Cette campagne est fermée/)).toBeVisible()
  await expect(page.getByLabel(/^Code comptage Agence de l’eau/)).toHaveValue('000GARDE')
  await page.getByRole('checkbox', {name: 'Ajouter à la campagne « Volumes 2026 »', exact: true}).uncheck()
  await page.getByRole('button', {name: 'Créer l’exploitation', exact: true}).click()
  await expect(page.getByText('L’exploitation a été créée.', {exact: true})).toBeVisible()
  const requests = await writes(context, token)
  expect(requests[1].body).not.toHaveProperty('campaignId')
  expect(requests[1].body.requestId).not.toBe(requests[0].body.requestId)
})

test('exploitation : navigation et édition sans section formulaires', async ({page, context}) => {
  const token = await authenticate(context, 'multi')
  await page.goto(`${frontUrl}/exploitations/${ids.firstExploitation}`)
  await expect(page.locator(`a[href="/points-prelevement/${ids.point}"]`).first()).toBeVisible()
  await expect(page.locator(`a[href="/preleveurs/${ids.preleveur}"]`).first()).toBeVisible()
  await expect(page.getByRole('region', {name: /Formulaires/})).toHaveCount(0)
  await page.getByRole('link', {name: 'Modifier l\'exploitation', exact: true}).click()
  await expect(page.getByLabel(/^Numéro de série du compteur 2/)).toHaveAttribute('readonly', '')
  await page.getByLabel(/^Fin d’activité/).fill('2026-12-31')
  await page.getByLabel(/^Code comptage Agence de l’eau/).fill('000CORRIGE')
  await page.getByRole('button', {name: 'Enregistrer les modifications', exact: true}).click()
  await expect(page).toHaveURL(`${frontUrl}/exploitations/${ids.firstExploitation}`)
  expect((await writes(context, token))[0].body).toEqual({version: 'exploitation-version', changes: {countingCode: '000CORRIGE', endDate: '2026-12-31'}})
})

test('clôture bloquée : ouvrir le formulaire en cours sans perdre les dates saisies', async ({page, context}) => {
  await authenticate(context, 'multi-pending-campaign')
  await page.goto(`${frontUrl}/exploitations/${ids.firstExploitation}/edit`)
  await page.getByLabel('Statut', {exact: true}).selectOption('TERMINEE')
  await page.getByLabel(/^Fin d’activité/).fill('2026-10-31')
  await page.getByRole('button', {name: 'Enregistrer les modifications', exact: true}).click()
  await expect(page.getByRole('link', {name: 'Voir le formulaire — Volumes 2026', exact: true})).toHaveAttribute('href', `/campagnes/${ids.campaign}/reponses/${ids.response}`)
  await expect(page.getByLabel(/^Fin d’activité/)).toHaveValue('2026-10-31')
})

test('préleveur : une seule adresse email et enregistrement des informations', async ({page, context}) => {
  const token = await authenticate(context)
  await page.goto(`${frontUrl}/preleveurs/${ids.preleveur}/coordonnees`)
  await expect(page.getByRole('heading', {name: 'Modifier le préleveur', exact: true})).toBeVisible()
  await expect(page.locator('input[type=email]')).toHaveCount(1)
  await page.getByLabel('Téléphone', {exact: true}).fill('0612345678')
  await page.getByLabel('Adresse email', {exact: true}).fill('nouveau@example.test')
  await page.getByRole('button', {name: 'Enregistrer les modifications', exact: true}).click()
  await expect(page.getByText('Les informations du préleveur ont été mises à jour.', {exact: true})).toBeVisible()
  const request = (await writes(context, token))[0]
  expect(request.body.version).toBe('contacts-1')
  expect(request.body.details).toMatchObject({phoneNumber: '0612345678', email: 'nouveau@example.test'})
  expect(request.body.details).not.toHaveProperty('contactEmails')
})

test('une erreur d’habilitation est visible et ne ressemble pas à une désactivation', async ({page, context}) => {
  const token = await authenticate(context, 'management-error')
  await page.goto(`${frontUrl}/preleveurs`)
  await expect(page.getByText('Vos autorisations de gestion ne peuvent pas être chargées.', {exact: true})).toBeVisible()
  await expect(page.getByRole('link', {name: 'Ajouter un préleveur', exact: true})).toHaveCount(0)
  expect(await writes(context, token)).toEqual([])
})

test('fiches point et préleveur : aucune section formulaires ni lecture des campagnes', async ({page, context}) => {
  const token = await authenticate(context, 'multi-existing-response')
  const reads = async () => (await context.request.get('http://127.0.0.1:3431/api/__collector-campaign-option-reads', {
    headers: {authorization: `Bearer ${token}`}
  })).json()
  await page.goto(`${frontUrl}/points-prelevement/${ids.point}`)
  await expect(page.getByRole('heading', {name: 'Exploitations', exact: true})).toBeVisible()
  await expect(page.getByRole('button', {name: /Formulaires/})).toHaveCount(0)
  await expect(page.getByRole('region', {name: /Formulaires/})).toHaveCount(0)
  await page.goto(`${frontUrl}/preleveurs/${ids.preleveur}`)
  await expect(page.getByRole('link', {name: 'Modifier le préleveur', exact: true})).toBeVisible()
  await expect(page.getByRole('button', {name: /Formulaires/})).toHaveCount(0)
  await expect(page.getByRole('region', {name: /Formulaires/})).toHaveCount(0)
  expect(await reads()).toEqual([])
  expect(await writes(context, token)).toEqual([])
})

test('préleveur suivi seulement historiquement : aucune création ou modification proposée', async ({page, context}) => {
  await authenticate(context, 'multi-historical-existing-response')
  await page.goto(`${frontUrl}/preleveurs/${ids.preleveur}`)
  for (const name of ['Ajouter un point', 'Ajouter une exploitation', 'Modifier le préleveur']) {
    await expect(page.getByRole('link', {name, exact: true})).toHaveCount(0)
  }
  await expect(page.getByRole('button', {name: /Formulaires de campagne/})).toHaveCount(0)
})

test('fiche PP : un collecteur voit ses exploitations partagées même sans gestion des points', async ({page, context}) => {
  const token = await authenticate(context, 'multi-disabled')
  await page.goto(`${frontUrl}/points-prelevement/${ids.point}`)
  await expect(page.getByRole('heading', {name: 'Exploitations', exact: true})).toBeVisible()
  const first = page.locator(`a[href="/exploitations/${ids.firstExploitation}"]`)
  const second = page.locator(`a[href="/exploitations/${ids.secondExploitation}"]`)
  await expect(first).toContainText('Ferme synthétique A')
  await expect(second).toContainText('Camille Test')
  await expect(first).toContainText('001')
  await expect(second).toContainText('002')
  await expect(page.getByRole('link', {name: 'Ajouter une exploitation', exact: true})).toHaveCount(0)
  await expect(page.getByRole('link', {name: 'Modifier le point de prélèvement', exact: true})).toHaveCount(0)
  await assertNoHorizontalOverflow(page)
  expect(await writes(context, token)).toEqual([])
})

test('fiche PP : une erreur de lecture des exploitations affiche une erreur explicite', async ({page, context}) => {
  await authenticate(context, 'multi-list-error')
  await page.goto(`${frontUrl}/points-prelevement/${ids.point}`)
  await expect(page.getByText('Exploitations indisponibles', {exact: true})).toBeVisible()
  await expect(page.getByText('Impossible de charger les exploitations de ce point. Rechargez la page pour réessayer.', {exact: true})).toBeVisible()
  await expect(page.getByText('Aucune exploitation renseignée pour le moment.', {exact: true})).toHaveCount(0)
})

test('édition partagée : champs protégés absents et version transmise', async ({page, context}, testInfo) => {
  const token = await authenticate(context)
  await page.goto(`${frontUrl}/points-prelevement/${ids.point}/edit`)
  await expect(page.getByText('Ces informations sont communes à toutes les exploitations de ce point.')).toBeVisible()
  await expect(page.getByLabel('Nom d’usage', {exact: true})).toBeEnabled()
  await expect(page.getByLabel('Nom du point *', {exact: true})).toHaveCount(0)
  await expect(page.getByLabel('Type de point *', {exact: true})).toHaveCount(0)
  await expect(page.getByText('Remarque interne (visible uniquement par les agents)')).toHaveCount(0)
  await expect(page.getByRole('button', {name: 'Supprimer', exact: true})).toHaveCount(0)
  await page.getByLabel('Nom d’usage', {exact: true}).fill('Forage corrigé')
  await page.screenshot({path: testInfo.outputPath('collector-edit.png'), fullPage: true})
  await page.getByRole('button', {name: 'Enregistrer les modifications', exact: true}).click()
  await expect(page).toHaveURL(`${frontUrl}/points-prelevement/${ids.point}`)
  expect((await writes(context, token))[0]).toEqual({path: `/api/collecteurs/me/points-prelevement/${ids.point}/form`, method: 'PATCH',
    body: {point: {usageName: 'Forage corrigé'}, exploitations: [], expectedUpdatedAt: '2026-10-07T12:00:00.000Z'}})
})

test('un conflit de version conserve la saisie et affiche une erreur claire', async ({page, context}) => {
  await authenticate(context, 'conflict')
  await page.goto(`${frontUrl}/points-prelevement/${ids.point}/edit`)
  await page.getByLabel('Nom d’usage', {exact: true}).fill('Correction conservée')
  await page.getByRole('button', {name: 'Enregistrer les modifications', exact: true}).click()
  await expect(page.getByText(/Ce point a été modifié depuis son ouverture/)).toBeVisible()
  await expect(page.getByLabel('Nom d’usage', {exact: true})).toHaveValue('Correction conservée')
  await expect(page.getByRole('button', {name: 'Enregistrer les modifications', exact: true})).toBeDisabled()
})

test('un point exceptionnel reste éditable sans déplacer sa localisation', async ({page, context}) => {
  await authenticate(context, 'exception')
  await page.goto(`${frontUrl}/points-prelevement/${ids.point}/edit`)
  await expect(page.getByLabel('Type de milieu *', {exact: true})).toBeDisabled()
  await expect(page.getByText(/rattachements territoriaux particuliers/)).toBeVisible()
  await expect(page.getByLabel('Nom d’usage', {exact: true})).toBeEnabled()
})

test('sans habilitation, le formulaire de création est inaccessible', async ({page, context}) => {
  await authenticate(context, 'disabled')
  await page.goto(`${frontUrl}/points-prelevement/new`)
  await expect(page.getByRole('button', {name: 'Créer le point et son exploitation'})).toHaveCount(0)
  await expect(page.getByText(/Vous n’avez pas|Accès refusé|accès|autorisé/i).first()).toBeVisible()
})

test('création avec nouveau préleveur : pas d’invitation implicite', async ({page, context}, testInfo) => {
  test.setTimeout(90000)
  const token = await authenticate(context)
  await page.goto(`${frontUrl}/points-prelevement/new`)
  await expect(page.getByLabel('Un nouveau préleveur', {exact: true})).toBeEnabled()
  await page.getByText('Un nouveau préleveur', {exact: true}).click()
  await expect(page.getByLabel('Un nouveau préleveur', {exact: true})).toBeChecked()
  await page.getByLabel('Type de préleveur *', {exact: true}).selectOption('IRRIGANT')
  await page.getByLabel('Nom *', {exact: true}).fill('Synthétique')
  await page.getByLabel('Prénom *', {exact: true}).fill('Camille')
  await expect(page.getByLabel('Envoyer un email d’accès', {exact: true})).not.toBeChecked()
  await page.getByLabel('Nom du point *', {exact: true}).fill('Nouveau forage synthétique')
  await page.getByLabel('Type de point *', {exact: true}).selectOption('PRELEVEMENT')
  await page.getByLabel('Type de milieu *', {exact: true}).selectOption('SUPERFICIELLE')
  await page.getByLabel(/^Identifiant interne Agence de l’eau/).fill('000AE')
  await page.getByLabel('Origine prélèvement / rejet', {exact: true}).selectOption('PLAN_EAU')
  await page.getByLabel('Volume nominal de la retenue (m³)', {exact: true}).fill('123.5')
  await page.getByLabel('Identifiant du plan d’eau', {exact: true}).fill('000RET')
  await page.getByText('Ou renseigner les coordonnées manuellement sous la carte', {exact: true}).scrollIntoViewIfNeeded()
  await page.getByRole('textbox', {name: /^X Lambert 93/}).fill('650000')
  await page.getByRole('textbox', {name: /^Y Lambert 93/}).fill('6860000')
  await page.getByRole('combobox', {name: 'Usage principal *', exact: true}).click()
  await page.getByRole('option', {name: '2A — Aspersion — 2 — Irrigation', exact: true}).click()
  await page.getByRole('button', {name: 'Usages secondaires', exact: true}).click()
  await page.getByRole('option', {name: '2B — Gravitaire', exact: true}).click()
  await page.getByRole('button', {name: 'Usages secondaires', exact: true}).press('Escape')
  await page.getByLabel(/^Code comptage Agence de l’eau/).fill('00012')
  await page.getByRole('button', {name: 'Ajouter un compteur', exact: true}).click()
  await page.getByLabel(/^Numéro de série du compteur 1/).fill('000SERIE')
  await page.getByRole('button', {name: 'Ajouter un compteur', exact: true}).click()
  const form = page.getByRole('group', {name: 'Création d’un point et de son exploitation', exact: true})
  await expect.poll(() => form.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
  await page.screenshot({path: testInfo.outputPath('collector-create.png'), fullPage: true})
  await page.getByRole('button', {name: 'Créer le point et son exploitation', exact: true}).click()
  await expect(page.getByText('Le point et son exploitation ont été créés.', {exact: true})).toBeVisible()
  await expect(page.getByRole('link', {name: 'Voir le point', exact: true})).toHaveAttribute('href', `/points-prelevement/${ids.created}`)
  await expect(page.getByRole('link', {name: 'Ouvrir le formulaire', exact: true})).toHaveCount(0)
  await expect(page).toHaveURL(`${frontUrl}/points-prelevement/new`)
  const requests = await writes(context, token)
  expect(requests).toHaveLength(1)
  expect(requests[0].body).toMatchObject({notifyAccountCreation: false, preleveur: {firstName: 'Camille'}, exploitation: {status: 'EN_ACTIVITE', usageId: usageIds.spray, secondaryUsageIds: [usageIds.gravity]}})
  expect(requests[0].body.requestId).toMatch(/^[a-f\d-]{36}$/)
  expect(requests[0].body.point).toMatchObject({waterAgencyInternalIdentifier: '000AE', waterBodyIdentifier: '000RET', reservoirNominalVolume: 123.5})
  expect(requests[0].body.exploitation).toMatchObject({countingCode: '00012', meters: [{serialNumber: '000SERIE'}]})
  expect(requests[0].body).not.toHaveProperty('campaignId')
})

test('plusieurs exploitations : correction ciblée, ajout et compteurs protégés', async ({page, context}, testInfo) => {
  const token = await authenticate(context, 'multi')
  await page.goto(`${frontUrl}/points-prelevement/${ids.point}/edit`)
  const first = page.getByRole('region', {name: 'Exploitation 1 — Ferme synthétique A — Irrigation', exact: true})
  const second = page.getByRole('region', {name: 'Exploitation 2 — Camille Test — Irrigation', exact: true})
  await expect(first.getByLabel(/^Code comptage Agence de l’eau/)).toHaveValue('001')
  await expect(second.getByLabel(/^Code comptage Agence de l’eau/)).toHaveValue('002')
  await expect(first.getByLabel(/^Numéro de série du compteur 2/)).toHaveAttribute('readonly', '')
  await expect(second.getByLabel(/^Numéro de série du compteur 1/)).toHaveAttribute('readonly', '')
  await expect(second.getByLabel(/^Numéro de série du compteur 2/)).toHaveAttribute('readonly', '')
  for (const reason of ['Compteur partagé entre plusieurs exploitations.', 'Compteur lié à un fournisseur de données.', 'Rattachement historique à vérifier.']) {
    await expect(page.getByText(`Correction par un administrateur. ${reason}`, {exact: true})).toBeVisible()
  }
  await first.getByLabel(/^Numéro de série du compteur 1/).fill('000CORRIGE')
  await second.getByLabel(/^Code comptage Agence de l’eau/).fill('00022')
  await second.getByRole('button', {name: 'Ajouter un compteur', exact: true}).click()
  await second.getByLabel(/^Numéro de série du compteur 3/).fill('000NOUVEAU')
  await page.getByLabel(/^Identifiant interne Agence de l’eau/).fill('000AE-CORRIGE')
  await assertNoHorizontalOverflow(page)
  await page.screenshot({path: testInfo.outputPath('collector-multiple-meters.png'), fullPage: true})
  await page.getByRole('button', {name: 'Enregistrer les modifications', exact: true}).click()
  await expect(page).toHaveURL(`${frontUrl}/points-prelevement/${ids.point}`)
  expect((await writes(context, token))[0].body).toEqual({expectedUpdatedAt: '2026-10-07T12:00:00.000Z', point: {waterAgencyInternalIdentifier: '000AE-CORRIGE'}, exploitations: [
    {id: ids.firstExploitation, meters: [{id: ids.manualMeter, expectedUpdatedAt: '2026-10-07T12:00:00.000Z', serialNumber: '000CORRIGE'}]},
    {id: ids.secondExploitation, countingCode: '00022', expectedCountingCode: '002', meters: [{serialNumber: '000NOUVEAU'}]}
  ]})
})

test('effacer le numéro conserve le compteur et ses autres rattachements', async ({page, context}) => {
  const token = await authenticate(context, 'multi')
  await page.goto(`${frontUrl}/points-prelevement/${ids.point}/edit`)
  const first = page.getByRole('region', {name: 'Exploitation 1 — Ferme synthétique A — Irrigation', exact: true})
  await first.getByLabel(/^Numéro de série du compteur 1/).fill('')
  await page.getByRole('button', {name: 'Enregistrer les modifications', exact: true}).click()
  await expect(page).toHaveURL(`${frontUrl}/points-prelevement/${ids.point}`)
  expect((await writes(context, token))[0].body).toEqual({expectedUpdatedAt: '2026-10-07T12:00:00.000Z', point: {}, exploitations: [
    {id: ids.firstExploitation, meters: [{id: ids.manualMeter, expectedUpdatedAt: '2026-10-07T12:00:00.000Z', serialNumber: null}]}
  ]})
})

test('sans modification, les exploitations et compteurs ne sont pas réécrits', async ({page, context}) => {
  const token = await authenticate(context, 'multi')
  await page.goto(`${frontUrl}/points-prelevement/${ids.point}/edit`)
  const first = page.getByRole('region', {name: 'Exploitation 1 — Ferme synthétique A — Irrigation', exact: true})
  await first.getByRole('button', {name: 'Ajouter un compteur', exact: true}).click()
  await page.getByRole('button', {name: 'Enregistrer les modifications', exact: true}).click()
  await expect(page).toHaveURL(`${frontUrl}/points-prelevement/${ids.point}`)
  expect(await writes(context, token)).toEqual([])
})

test('un formulaire collecteur indisponible ne bascule pas sur le formulaire agent', async ({page, context}) => {
  const token = await authenticate(context, 'form-error')
  await page.goto(`${frontUrl}/points-prelevement/${ids.point}/edit`)
  await expect(page.getByText('Le formulaire n’a pas pu être chargé.', {exact: true})).toBeVisible()
  await expect(page.getByRole('button', {name: 'Enregistrer les modifications', exact: true})).toHaveCount(0)
  await expect(page.getByLabel(/^Identifiant interne Agence de l’eau/)).toHaveCount(0)
  expect(await writes(context, token)).toEqual([])
})

test('la création attend le chargement interactif avant de permettre la saisie', async ({page, context}) => {
  await authenticate(context)
  const scripts = Promise.withResolvers()
  await page.route('**/_next/static/**/*.js', async route => {
    await scripts.promise
    await route.continue()
  })
  await page.goto(`${frontUrl}/points-prelevement/new`, {waitUntil: 'commit'})
  const choice = page.getByLabel('Un nouveau préleveur', {exact: true})
  try {
    await expect(choice).toBeDisabled()
  } finally {
    scripts.resolve()
  }
  await expect(choice).toBeEnabled()
  await choice.focus()
  await choice.press('Space')
  await expect(page.getByLabel('Nom *', {exact: true})).toBeVisible()
})

test('un admin active puis révoque sans supprimer les zones choisies', async ({page, context}) => {
  const token = await authenticate(context, 'admin')
  await page.goto(`${frontUrl}/declarants/${ids.collector}/gestion`)
  const enabled = page.getByLabel('Autoriser ce collecteur', {exact: true})
  await expect(enabled).not.toBeChecked()
  const zones = page.getByRole('button', {name: 'Zones où créer ou déplacer un point', exact: true})
  await expect(zones).toHaveCount(0)
  await enabled.check()
  await expect(zones).toBeVisible()
  await page.getByRole('button', {name: 'Enregistrer les droits', exact: true}).click()
  await expect(page.getByText('Autorisation enregistrée.', {exact: true})).toBeVisible()
  await enabled.uncheck()
  await expect(zones).toHaveCount(0)
  await page.getByRole('button', {name: 'Enregistrer les droits', exact: true}).click()
  await expect(page.getByText('Autorisation retirée. Les autres droits sont conservés.')).toBeVisible()
  await enabled.check()
  await expect(zones).toContainText('Territoire synthétique')
  expect((await writes(context, token)).map(item => item.body)).toEqual([
    {enabled: true, zoneIds: [ids.zone]}, {enabled: false, zoneIds: [ids.zone]}
  ])
})

test('gestion du déclarant : sections accessibles et formulaire conservé dans les deux thèmes', async ({page, context}, testInfo) => {
  const token = await authenticate(context, 'admin')
  await page.goto(`${frontUrl}/declarants/${ids.collector}/gestion`)
  await expect(page.getByRole('heading', {level: 1})).toHaveText('Gestion du déclarant')
  await expect(page.getByRole('link', {name: 'Retour à la fiche', exact: true})).toHaveAttribute('href', `/declarants/${ids.collector}`)
  const titles = ['Création et modification des points', 'Quels agents peuvent consulter ce déclarant ?', 'Types de déclaration autorisés',
    'Connexion temporaire', 'Notification du compte', 'Supprimer le déclarant']
  for (const title of titles) {
    await expect(page.getByRole('heading', {level: 2, name: title, exact: true})).toBeVisible()
    await expect(page.getByRole('region', {name: title, exact: true})).toBeVisible()
  }
  await expect(page.getByRole('heading', {name: 'Déclaration annuelle des volumes prélevés', exact: true})).toBeVisible()
  const enabled = page.getByLabel('Autoriser ce collecteur', {exact: true})
  await enabled.check()
  const card = page.getByRole('region', {name: 'Création et modification des points', exact: true})
  const backgrounds = []
  for (const [index, theme] of ['light', 'dark', 'light'].entries()) {
    await setTheme(page, theme)
    await expect(enabled).toBeChecked()
    await expect(page.getByRole('button', {name: 'Enregistrer les droits', exact: true})).toBeEnabled()
    await assertNoHorizontalOverflow(page)
    const background = await card.evaluate(element => getComputedStyle(element).backgroundColor)
    expect(background).not.toBe('rgba(0, 0, 0, 0)')
    backgrounds.push(background)
    await page.screenshot({path: testInfo.outputPath(`declarant-management-${index}-${theme}.png`), fullPage: true, animations: 'disabled'})
  }
  expect(backgrounds[1]).not.toBe(backgrounds[0])
  expect(backgrounds[2]).toBe(backgrounds[0])
  expect(await writes(context, token)).toEqual([])
})

test('gestion du déclarant : annuler invitation et suppression ne déclenche aucune écriture', async ({page, context}) => {
  const token = await authenticate(context, 'admin')
  await page.goto(`${frontUrl}/declarants/${ids.collector}/gestion`)
  const notification = page.getByRole('region', {name: 'Notification du compte', exact: true})
  const invite = notification.getByRole('button', {name: 'Envoyer le mail de compte', exact: true})
  // The management cards share a React tree. This action becomes enabled after hydration.
  await expect(page.getByRole('button', {name: 'Ajouter un type', exact: true})).toBeEnabled()
  await invite.click()
  await expect(notification.getByText(/Confirmer l’envoi du mail de création de compte/)).toBeVisible()
  await assertNoHorizontalOverflow(page)
  expect(await writes(context, token)).toEqual([])
  await notification.getByRole('button', {name: 'Annuler', exact: true}).click()
  await expect(invite).toBeVisible()

  const deletion = page.getByRole('region', {name: 'Supprimer le déclarant', exact: true})
  const remove = deletion.getByRole('button', {name: 'Supprimer', exact: true})
  await remove.click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog.getByText(/Cette action est irréversible/)).toBeVisible()
  await assertNoHorizontalOverflow(page)
  expect(await writes(context, token)).toEqual([])
  await dialog.getByRole('button', {name: 'Annuler', exact: true}).click()
  await expect(dialog).not.toBeVisible()
  await expect(remove).toBeFocused()
  await remove.click()
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).not.toBeVisible()
  await expect(remove).toBeFocused()
  expect(await writes(context, token)).toEqual([])
})

test('gestion du déclarant : un agent en lecture seule ne voit aucune action de gestion', async ({page, context}) => {
  const token = await authenticate(context, 'readonly')
  await page.goto(`${frontUrl}/declarants/${ids.collector}/gestion`)
  await expect(page.getByRole('heading', {level: 1, name: 'Gestion du déclarant', exact: true})).toBeVisible()
  await expect(page.getByRole('heading', {level: 2})).toHaveText(['Types de déclaration autorisés'])
  await expect(page.getByRole('heading', {name: 'Déclaration annuelle des volumes prélevés', exact: true})).toBeVisible()
  for (const name of ['Ajouter un type', 'Autoriser', 'Modifier', 'Retirer', 'Envoyer le mail de compte', 'Supprimer', 'Prendre la place de ce déclarant']) {
    await expect(page.getByRole('button', {name, exact: true})).toHaveCount(0)
  }
  await assertNoHorizontalOverflow(page)
  expect(await writes(context, token)).toEqual([])
})

test('types autorisés : liste simple et ajout sans limite de dates', async ({page, context}) => {
  const token = await authenticate(context, 'admin')
  const scripts = Promise.withResolvers()
  await page.route('**/_next/static/**/*.js', async route => {
    await scripts.promise
    await route.continue()
  })
  await page.goto(`${frontUrl}/declarants/${ids.collector}/gestion`, {waitUntil: 'commit'})
  const card = page.getByRole('region', {name: 'Types de déclaration autorisés', exact: true})
  const add = card.getByRole('button', {name: 'Ajouter un type', exact: true})
  try {
    for (const name of ['Ajouter un type', 'Modifier', 'Retirer']) {
      await expect(card.getByRole('button', {name, exact: true})).toBeDisabled()
    }
  } finally {
    scripts.resolve()
  }
  await expect(add).toBeEnabled()
  await expect(card.getByText('À partir du 01/01/2026', {exact: true})).toBeVisible()
  await expect(card.getByText(/VOLUMES_ANNUELS|Version|Non bornée/)).toHaveCount(0)
  await expect(card.getByLabel('Type de déclaration', {exact: true})).toHaveCount(0)
  await add.click()
  const select = card.getByLabel('Type de déclaration', {exact: true})
  await expect(select).toBeFocused()
  await select.selectOption(ids.secondDeclarationType)
  await expect(select.locator('option:checked')).toHaveText('Relevés de compteurs')
  await expect(card.getByLabel('Date de début (facultative)', {exact: true})).not.toBeVisible()
  await expect(card.getByText('Sans limite de dates', {exact: true})).toBeVisible()
  await assertNoHorizontalOverflow(page)
  await card.getByRole('button', {name: 'Ajouter', exact: true}).click()
  await expect(card.getByText('Autorisation ajoutée.', {exact: true})).toBeVisible()
  await expect(card.getByRole('heading', {name: 'Relevés de compteurs', exact: true})).toBeVisible()
  await expect(add).toBeFocused()
  expect(await writes(context, token)).toEqual([{
    path: `/api/declarants/${ids.collector}/declaration-types`, method: 'POST',
    body: {declarationTypeId: ids.secondDeclarationType, startDate: null, endDate: null}
  }])
})

test('types autorisés : annulation sans écriture et période conservée quand le volet est fermé', async ({page, context}) => {
  const token = await authenticate(context, 'admin')
  await page.goto(`${frontUrl}/declarants/${ids.collector}/gestion`)
  const card = page.getByRole('region', {name: 'Types de déclaration autorisés', exact: true})
  const add = card.getByRole('button', {name: 'Ajouter un type', exact: true})
  await add.click()
  await card.getByLabel('Type de déclaration', {exact: true}).selectOption(ids.secondDeclarationType)
  await card.getByRole('button', {name: 'Annuler', exact: true}).click()
  await expect(add).toBeFocused()
  expect(await writes(context, token)).toEqual([])
  const modify = card.getByRole('button', {name: 'Modifier', exact: true})
  await modify.click()
  const start = card.getByLabel('Date de début (facultative)', {exact: true})
  await expect(start).toBeVisible()
  await expect(start).toHaveValue('2026-01-01')
  await card.getByLabel('Type de déclaration', {exact: true}).press('Escape')
  await expect(modify).toBeFocused()
  expect(await writes(context, token)).toEqual([])
  await modify.click()
  await card.getByLabel('Date de fin (facultative)', {exact: true}).fill('2026-12-31')
  await card.getByRole('button', {name: 'Limiter à une période', exact: true}).click()
  await expect(start).not.toBeVisible()
  await expect(card.getByText('Du 01/01/2026 au 31/12/2026', {exact: true})).toBeVisible()
  await assertNoHorizontalOverflow(page)
  await card.getByRole('button', {name: 'Enregistrer', exact: true}).click()
  await expect(card.getByText('Autorisation mise à jour.', {exact: true})).toBeVisible()
  await expect(card.getByText('Du 01/01/2026 au 31/12/2026', {exact: true})).toBeVisible()
  expect(await writes(context, token)).toEqual([{
    path: `/api/declarants/${ids.collector}/declaration-types/${ids.declarationTypeLink}`, method: 'PUT',
    body: {declarationTypeId: ids.declarationType, startDate: '2026-01-01', endDate: '2026-12-31'}
  }])
})

test('types autorisés : erreur visible et saisie conservée', async ({page, context}) => {
  const token = await authenticate(context, 'admin-type-error')
  await page.goto(`${frontUrl}/declarants/${ids.collector}/gestion`)
  const card = page.getByRole('region', {name: 'Types de déclaration autorisés', exact: true})
  await card.getByRole('button', {name: 'Ajouter un type', exact: true}).click()
  await card.getByLabel('Type de déclaration', {exact: true}).selectOption(ids.declarationType)
  await card.getByRole('button', {name: 'Limiter à une période', exact: true}).click()
  await card.getByLabel('Date de début (facultative)', {exact: true}).fill('2026-06-01')
  await card.getByRole('button', {name: 'Limiter à une période', exact: true}).click()
  await card.getByRole('button', {name: 'Ajouter', exact: true}).click()
  await expect(card.getByRole('alert')).toContainText('Une autorisation existe déjà sur cette période.')
  await expect(card.getByLabel('Type de déclaration', {exact: true})).toHaveValue(ids.declarationType)
  await expect(card.getByText('À partir du 01/06/2026', {exact: true})).toBeVisible()
  await card.getByRole('button', {name: 'Limiter à une période', exact: true}).click()
  await expect(card.getByLabel('Date de début (facultative)', {exact: true})).toHaveValue('2026-06-01')
  expect(await writes(context, token)).toHaveLength(1)
})

test('types autorisés : le retrait exige toujours une confirmation', async ({page, context}) => {
  const token = await authenticate(context, 'admin')
  await page.goto(`${frontUrl}/declarants/${ids.collector}/gestion`)
  const card = page.getByRole('region', {name: 'Types de déclaration autorisés', exact: true})
  // Wait for client-side DSFR initialization, not only the server-rendered buttons.
  await expect(page.getByRole('button', {name: "Paramètres d'affichage", exact: true}))
    .toHaveAttribute('data-fr-js-modal-button', 'true')
  const confirmRemoval = async decision => {
    const handled = page.waitForEvent('dialog').then(async dialog => {
      expect(dialog.type()).toBe('confirm')
      expect(dialog.message()).toBe('Retirer l’autorisation « Déclaration annuelle des volumes prélevés » de ce déclarant ?')
      await dialog[decision]()
    })
    await Promise.all([handled, card.getByRole('button', {name: 'Retirer', exact: true}).click()])
  }
  // Finish the first decision before registering the next dialog handler.
  await confirmRemoval('dismiss')
  await expect(card.getByRole('heading', {name: 'Déclaration annuelle des volumes prélevés', exact: true})).toBeVisible()
  expect(await writes(context, token)).toEqual([])
  await confirmRemoval('accept')
  await expect(card.getByText('Autorisation retirée.', {exact: true})).toBeVisible()
  await expect(card.getByRole('heading', {name: 'Déclaration annuelle des volumes prélevés', exact: true})).toHaveCount(0)
  expect(await writes(context, token)).toEqual([{
    path: `/api/declarants/${ids.collector}/declaration-types/${ids.declarationTypeLink}`, method: 'DELETE', body: null
  }])
})
