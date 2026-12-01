import {createHash} from 'node:crypto'
import {Suspense} from 'react'

import {forbidden} from 'next/navigation'

import DashboardPage from '@/components/dashboard/dashboard-page.js'
import DashboardDeclarationActions, {preloadDashboardDeclarationActions} from '@/components/dashboard/dashboard-declaration-actions.js'
import {StartDsfrOnHydration} from '@/dsfr-bootstrap/index.js'
import {getDashboardTerritoryAction} from '@/server/actions/dashboard.js'
import {getCurrentSessionInfo} from '@/server/actions/user.js'

export const metadata = {
  title: 'Tableau de bord'
}

export const dynamic = 'force-dynamic'

function splitZoneCodes(value) {
  const values = Array.isArray(value) ? value : [value]

  return [
    ...new Set(
      values
        .flatMap(item => String(item ?? '').split(','))
        .map(item => item.trim())
        .filter(Boolean)
    )
  ]
}

function getSearchParamValue(value) {
  return Array.isArray(value) ? value[0] : value
}

const Page = async ({searchParams}) => {
  const resolvedSearchParams = await searchParams
  const requestedPeriodType = getSearchParamValue(resolvedSearchParams?.periodType)
  const requestedPeriod = getSearchParamValue(resolvedSearchParams?.period)
  const requestedYear = getSearchParamValue(resolvedSearchParams?.year)
  const requestedWaterBodyTypes = getSearchParamValue(resolvedSearchParams?.waterBodyTypes)
  const requestedWaterBodyType = getSearchParamValue(resolvedSearchParams?.waterBodyType)
  const userResult = await getCurrentSessionInfo()
  const sessionUser = userResult.data?.user
  if (!userResult.success || !sessionUser?.id) {
    return (
      <main className='fr-container fr-py-6w'>
        <h1>Tableau de bord</h1>
        <p role='alert'>Votre session n’a pas pu être vérifiée. Réessayez dans un instant.</p>
        <a className='fr-btn fr-btn--secondary' href='/tableau-de-bord'>Réessayer</a>
      </main>
    )
  }
  const role = userResult.data?.role
  if (!['INSTRUCTOR', 'ADMIN', 'DECLARANT'].includes(role)) {
    forbidden()
  }

  const user = {
    id: sessionUser.id,
    declarantRole: userResult.data.declarantRole ?? sessionUser.declarantRole,
    firstName: sessionUser.firstName,
    lastName: sessionUser.lastName,
    name: sessionUser.name,
    socialReason: sessionUser.socialReason,
    role
  }
  const isDeclarant = role === 'DECLARANT'
  const isPreleveur = user.declarantRole !== 'COLLECTEUR'
  if (isDeclarant) preloadDashboardDeclarationActions(isPreleveur)
  const initialFilters = {
    includePoints: false,
    origin: getSearchParamValue(resolvedSearchParams?.origin) || 'auto',
    flowType: getSearchParamValue(resolvedSearchParams?.flowType) === 'REJET' ? 'REJET' : 'PRELEVEMENT',
    period: requestedPeriod,
    periodType: requestedPeriodType,
    waterBodyType: requestedWaterBodyType,
    waterBodyTypes: requestedWaterBodyTypes,
    year: requestedYear,
    ...(role === 'ADMIN' && {zoneCodes: splitZoneCodes(resolvedSearchParams?.zones)})
  }
  // The map and declaration actions must not wait for historical aggregations.
  // Declarants do not display the territorial point-count/usage tiles either.
  const dashboardResult = await getDashboardTerritoryAction({
    ...initialFilters,
    sections: isDeclarant ? ['context'] : ['context', 'metrics']
  })

  const dashboard = dashboardResult.success ? dashboardResult.data : null
  // Start the authorized read before sending the page. React streams the result
  // independently; the map and the filters do not wait for historical volumes.
  const initialStatistics = dashboard && (role === 'ADMIN' || dashboard.selectedZoneId)
    && !(dashboard.registeredPrelevements && dashboard.volumesByUsage)
    ? getDashboardTerritoryAction({
      ...initialFilters,
      ...(role === 'ADMIN' ? {zoneCodes: dashboard.selectedZoneCodes} : {zoneId: dashboard.selectedZoneId}),
      sections: ['registeredPrelevements', 'volumesByUsage']
    }, {background: true})
    : null

  return (
    <>
      <StartDsfrOnHydration />

      <DashboardPage
        // A server refresh can change accessible zones or point counts without
        // changing the URL. A digest resets the filters without streaming the entire scope twice.
        key={createHash('sha256').update(JSON.stringify([user.id, initialFilters, dashboardResult])).digest('base64url')}
        declarationActions={isDeclarant ? (
          <Suspense fallback={<div className='min-h-32 p-5 text-gray-600' role='status'>Chargement de vos déclarations…</div>}>
            <DashboardDeclarationActions isPreleveur={isPreleveur} />
          </Suspense>
        ) : null}
        initialDashboard={dashboard}
        initialError={dashboardResult.success ? null : dashboardResult.error}
        initialFilters={initialFilters}
        initialStatistics={initialStatistics}
        user={user}
      />
    </>
  )
}

export default Page
