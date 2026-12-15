import {Suspense} from 'react'

import {Alert} from '@codegouvfr/react-dsfr/Alert'
import Link from 'next/link'
import {notFound, redirect} from 'next/navigation'

import {buildPageTitle} from '@/app/metadata-utils.js'
import ExploitationsList from '@/components/exploitations/exploitations-list.js'
import CollectorManagementUnavailable from '@/components/collectors/management-unavailable.js'
import PointIdentification from '@/components/points-prelevement/point-identification.js'
import PointLocalisation from '@/components/points-prelevement/point-localisation.js'
import SeriesExplorer from '@/components/points-prelevement/series-explorer.js'
import ResourceDeleteAction from '@/components/ui/resource-delete-action.js'
import {StartDsfrOnHydration} from '@/dsfr-bootstrap/index.js'
import {getMissingPointsReturnURL, getNewExploitationURL, getPointPrelevementURL} from '@/lib/urls.js'
import {getPointPrelevementAction, getExploitationsByPointIdAction} from '@/server/actions/points-prelevement.js'
import {getAggregatedSeriesOptionsAction} from '@/server/actions/series.js'
import {getCurrentSessionInfo} from '@/server/actions/user.js'
import {getMyCollectorPointManagementAction} from '@/server/actions/collector-points.js'
import {getPointPrelevementLabel} from '@/utils/point-prelevement.js'

const PointCollectorManagement = async () => (
  <CollectorManagementUnavailable result={await getMyCollectorPointManagementAction()} />
)

const PointSeries = async ({seriesPromise, pointIds}) => {
  const result = await seriesPromise
  if (!result.success) {
    return (
      <Alert
        severity='error'
        title='Graphiques indisponibles'
        description={result.code === 403
          ? 'Vous n’avez pas accès aux mesures de ce point.'
          : 'Impossible de charger les mesures de ce point. Rechargez la page pour réessayer.'}
      />
    )
  }

  return <SeriesExplorer pointIds={pointIds} seriesOptions={result.data} />
}

const PointExploitations = async ({exploitationsPromise, pointId, canCreate}) => {
  const result = await exploitationsPromise
  if (!result.success) {
    return (
      <Alert
        severity='error'
        title='Exploitations indisponibles'
        description='Impossible de charger les exploitations de ce point. Rechargez la page pour réessayer.'
      />
    )
  }

  return (
    <>
      <ExploitationsList
        exploitations={result.data || []}
        createHref={canCreate ? getNewExploitationURL({idPoint: pointId}) : undefined}
        canCreate={canCreate}
      />
    </>
  )
}

export async function generateMetadata({params}) {
  const {id} = await params
  const [result, userResult] = await Promise.all([
    getPointPrelevementAction(id),
    getCurrentSessionInfo()
  ])
  const preferUsageName = userResult?.data?.role === 'DECLARANT'

  return buildPageTitle([
    result.success && result.data
      ? getPointPrelevementLabel({pointPrelevement: result.data, preferUsageName})
      : null
  ], 'Point de prélèvement')
}

const Page = async ({params, searchParams}) => {
  const {id} = await params
  const [userResult, pointResult] = await Promise.all([
    getCurrentSessionInfo(),
    getPointPrelevementAction(id)
  ])
  const role = userResult?.data?.role ?? null
  const preferUsageName = role === 'DECLARANT'

  if (!pointResult.success || !pointResult.data) {
    notFound()
  }

  const pointPrelevement = pointResult.data
  if (pointPrelevement.id !== id) {
    redirect(getPointPrelevementURL(pointPrelevement, {searchParams: await searchParams}))
  }

  const returnTo = getMissingPointsReturnURL((await searchParams)?.returnTo)
  const permissions = new Set(pointPrelevement.right?.permissions || [])
  const can = permission => role === 'ADMIN'
    || (role === 'INSTRUCTOR' && permissions.has(permission))
  const isDeclarantViewer = role === 'DECLARANT'
  const pointIds = [pointPrelevement.id]
  const seriesPromise = (isDeclarantViewer || can('pp.volumes.read'))
    ? getAggregatedSeriesOptionsAction({pointIds}, {forbiddenOnAccessDenied: false})
    : null
  const exploitationsPromise = (isDeclarantViewer || can('exploitation.list'))
    ? getExploitationsByPointIdAction(pointPrelevement.id)
    : null

  return (
    <>
      <StartDsfrOnHydration />

      <div className='flex flex-col gap-8 mb-16'>
        {returnTo && (
          <Link className='fr-link fr-icon-arrow-left-line fr-link--icon-left self-start' href={returnTo} prefetch={false}>
            Retour aux points sans déclaration
          </Link>
        )}
        <PointIdentification
          pointPrelevement={pointPrelevement}
          preferUsageName={preferUsageName}
        />
        <PointLocalisation
          pointPrelevement={pointPrelevement}
        />
        {userResult?.data?.declarantRole === 'COLLECTEUR' && (
          <Suspense fallback={null}>
            <PointCollectorManagement />
          </Suspense>
        )}
        {seriesPromise && (
          <Suspense fallback={<div className='flex min-h-[240px] items-center justify-center bg-gray-100' role='status'>Chargement des séries…</div>}>
            <PointSeries seriesPromise={seriesPromise} pointIds={pointIds} />
          </Suspense>
        )}
        {exploitationsPromise && (
          <Suspense fallback={<p role='status'>Chargement des exploitations…</p>}>
            <PointExploitations
              exploitationsPromise={exploitationsPromise}
              pointId={pointPrelevement.id}
              canCreate={can('exploitation.create') || pointPrelevement.right?.canCreateExploitation === true}
            />
          </Suspense>
        )}
        {can('pp.delete') && !can('pp.update') && (
          <ResourceDeleteAction
            id={pointPrelevement.id}
            redirectHref='/points-prelevement'
            resource='point'
          />
        )}
      </div>
    </>
  )
}

export default Page
