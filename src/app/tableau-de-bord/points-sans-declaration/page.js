import Link from 'next/link'

import {StartDsfrOnHydration} from '@/dsfr-bootstrap/index.js'
import {buildMissingPointsSearch} from '@/lib/dashboard-api.js'
import {fetchJSON, withErrorHandling} from '@/server/api-wrapper.js'

export const metadata = {title: 'Points sans déclaration'}
export const dynamic = 'force-dynamic'

export default async function MissingPointsPage({searchParams}) {
  const {zoneId, zones, period, periodType, page} = await searchParams
  const filters = {zoneId, zoneCodes: typeof zones === 'string' ? zones.split(',') : [], period, periodType}
  const linkToPage = number => buildMissingPointsSearch({...filters, page: number})
  const result = await withErrorHandling(() => fetchJSON(`api/dashboard/missing-points${linkToPage(page)}`))
  const data = result.data
  return (
    <main className='fr-container fr-py-5w'>
      <StartDsfrOnHydration />
      <Link href='/tableau-de-bord'>Tableau de bord</Link>
      <h1 className='fr-h2 fr-mt-3w'>Points sans déclaration</h1>
      {result.success ? (
        <>
          <p>{data.total} point{data.total > 1 ? 's' : ''} sans déclaration · {data.periodLabel}</p>
          {data.points.length > 0 && (
            <table className='w-full text-left'>
              <caption className='sr-only'>Points sans déclaration pour la période sélectionnée</caption>
              <thead><tr><th scope='col'>Point</th><th scope='col'>Type</th></tr></thead>
              <tbody>
                {data.points.map(point => (
                  <tr className='border-t border-gray-200' key={point.id}><td className='py-2'>{point.name}</td><td>{point.flowType === 'REJET' ? 'Rejet' : 'Prélèvement'}</td></tr>
                ))}
              </tbody>
            </table>
          )}
          {data.total > data.pageSize && (
            <nav aria-label='Pagination des points sans déclaration' className='fr-mt-3w flex flex-wrap items-center gap-4'>
              {data.page > 1 && <Link href={linkToPage(data.page - 1)} prefetch={false}>Page précédente</Link>}
              <span>Page {data.page} sur {Math.ceil(data.total / data.pageSize)}</span>
              {data.page * data.pageSize < data.total && <Link href={linkToPage(data.page + 1)} prefetch={false}>Page suivante</Link>}
            </nav>
          )}
        </>
      ) : <p role='alert'>{result.error || 'Impossible de charger la liste des points.'}</p>}
    </main>
  )
}
