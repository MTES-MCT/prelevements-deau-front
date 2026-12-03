import Link from 'next/link'
import {Alert} from '@codegouvfr/react-dsfr/Alert'

import MissingPointsList from '@/components/dashboard/missing-points-list.js'
import {zoneTypePresentations} from '@/components/zones/zone-types.js'
import {StartDsfrOnHydration} from '@/dsfr-bootstrap/index.js'
import {buildMissingPointsSearch, normalizeMissingPointsQuery} from '@/lib/dashboard-api.js'
import {currentMissingPointsPeriod} from '@/lib/missing-points-period.js'
import {fetchJSON, withErrorHandling} from '@/server/api-wrapper.js'

export const metadata = {title: 'Points de prélèvement sans déclaration'}
export const dynamic = 'force-dynamic'

export default async function MissingPointsPage({searchParams}) {
  const {zoneId, zones, period, periodType, page, pageSize, q, usageId} = await searchParams
  const granularity = periodType === 'week' ? 'week' : 'month'
  const latestPeriod = currentMissingPointsPeriod(granularity)
  const scope = {zoneId, zoneCodes: typeof zones === 'string' ? zones.split(',') : [],
    period: typeof period === 'string' && period && period <= latestPeriod ? period : latestPeriod, periodType: granularity}
  const filters = {...scope, q: normalizeMissingPointsQuery(q), usageId}
  const search = buildMissingPointsSearch({...filters, page, pageSize})
  const result = await withErrorHandling(() => fetchJSON(`api/dashboard/missing-points${search}`))
  const data = result.data

  return (
    <main className='min-h-screen bg-[#f7f7fb] pb-12'>
      <StartDsfrOnHydration />
      <div className='fr-container pt-6 md:pt-8'>
        <Link className='fr-link fr-link--sm fr-icon-arrow-left-line fr-link--icon-left' href={'/tableau-de-bord' + buildMissingPointsSearch(scope)}>Tableau de bord</Link>
        <div className='mb-4 mt-4'>
          <h1 className='fr-h3 fr-mb-1v'>Points de prélèvement sans déclaration</h1>
          {result.success && <p className='fr-text--sm fr-mb-0 text-gray-700'>
            {[...(data.zones ?? []).map(zone => [zoneTypePresentations[zone.type]?.label, zone.name].filter(Boolean).join(' · ')), data.periodLabel].filter(Boolean).join(' · ')}
          </p>}
        </div>
        {result.success
          ? <MissingPointsList filters={filters} data={data} latestPeriod={latestPeriod} />
          : <Alert severity='error' title='Liste indisponible' description={result.error || 'Impossible de charger les points sans déclaration.'} />}
      </div>
    </main>
  )
}
