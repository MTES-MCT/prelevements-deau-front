'use client'

import {useEffect, useRef, useState, useTransition} from 'react'
import Link from 'next/link'
import {useRouter} from 'next/navigation'
import {Button} from '@codegouvfr/react-dsfr/Button'

import {DeclarationResultsToolbar, DeclarationsPagination} from '@/components/declarations/declaration-pagination.js'
import {buildMissingPointsSearch, MISSING_POINT_SEARCH_MAX_LENGTH} from '@/lib/dashboard-api.js'
import {getPointFlowTypeLabel} from '@/lib/point-flow-types.js'
import {getPointPrelevementURL} from '@/lib/urls.js'
import {getUsageLabel} from '@/lib/water-uses.js'

const listPath = '/tableau-de-bord/points-sans-declaration'
const grid = 'md:grid-cols-[minmax(0,1.3fr)_minmax(0,.9fr)_minmax(0,1.4fr)_minmax(0,.9fr)]'

function Establishments({items = []}) {
  if (!items.length) return '—'
  return <ul className='m-0 list-none space-y-1 p-0'>
    {items.map(({name, countingCodes = []}, i) => <li className='p-0' key={i}>
      {name && <span>{name}</span>}
      {countingCodes.length > 0 && <span className='block text-xs text-gray-600'>
        {countingCodes.length === 1 ? 'Code comptage' : 'Codes comptage'} · {countingCodes.join(', ')}
      </span>}
    </li>)}
  </ul>
}

function PointRow({point, returnTo}) {
  const name = point.name || 'Point sans nom'
  return <li className={`grid gap-1.5 px-4 py-3 text-sm text-gray-900 md:gap-4 ${grid}`}>
    <div className='min-w-0 break-words'>
      {point.canReadDetail === true
        ? <Link className='fr-link font-semibold' href={getPointPrelevementURL(point, {searchParams: {returnTo}})} prefetch={false}>{name}</Link>
        : <strong>{name}</strong>}
      <span className='block text-xs text-gray-600'>{getPointFlowTypeLabel(point)}</span>
    </div>
    <div className='min-w-0 break-words'><span className='text-gray-600 md:sr-only'>Commune · </span>{point.communeName || '—'}</div>
    <div className='min-w-0 break-words'><span className='text-gray-600 md:sr-only'>Préleveurs et établissements</span><Establishments items={point.establishments} /></div>
    <div className='min-w-0 break-words'><span className='text-gray-600 md:sr-only'>Usage · </span>{point.usages?.map(getUsageLabel).join(' · ') || '—'}</div>
  </li>
}

export default function MissingPointsList({data, filters}) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [query, setQuery] = useState(filters.q ?? '')
  const [usage, setUsage] = useState(filters.usageId ?? '')
  const resultsRef = useRef(null)
  const {page, pageSize, total} = data
  const pagination = {page, pageSize, total, totalPages: Math.ceil(total / pageSize)}
  const href = changes => listPath + buildMissingPointsSearch({...filters, page, pageSize, ...changes})
  const currentHref = href({})
  const focusAfterNavigation = useRef(false)
  const emptyRef = useRef(null)
  useEffect(() => {
    setQuery(filters.q ?? '')
    setUsage(filters.usageId ?? '')
    if (focusAfterNavigation.current) {
      (resultsRef.current ?? emptyRef.current)?.focus()
      focusAfterNavigation.current = false
    }
  }, [currentHref, filters.q, filters.usageId])
  const navigate = changes => {
    const next = href(changes)
    if (next === currentHref) return
    focusAfterNavigation.current = true
    startTransition(() => router.push(next, {scroll: false}))
  }
  const changePage = page => navigate({page})
  const submit = event => {
    event.preventDefault()
    navigate({q: query.trim(), usageId: usage, page: 1})
  }

  return <div className='flex flex-col gap-3'>
    <form className='border border-gray-200 bg-white px-4 py-3' aria-label='Filtres des points sans déclaration' onSubmit={submit}>
      <fieldset disabled={pending} className='m-0 min-w-0 border-0 p-0'>
        <legend className='sr-only'>Filtres des points sans déclaration</legend>
        <div className='grid gap-3 md:grid-cols-[minmax(0,2fr)_minmax(12rem,1fr)] md:items-end'>
          <div className='fr-input-group fr-mb-0'>
            <label className='fr-label' htmlFor='missing-point-search'>Rechercher un point
              <span className='fr-hint-text'>Nom du point, commune, préleveur, établissement ou code comptage</span>
            </label>
            <input id='missing-point-search' className='fr-input' type='search' maxLength={MISSING_POINT_SEARCH_MAX_LENGTH} value={query} onChange={event => setQuery(event.target.value)} />
          </div>
          <div className='fr-select-group fr-mb-0'>
            <label className='fr-label' htmlFor='missing-usage'>Usage</label>
            <select id='missing-usage' className='fr-select' value={usage} onChange={event => setUsage(event.target.value)}>
              <option value=''>Tous les usages</option>
              {(data.usageOptions ?? []).map(option => <option key={option.id} value={option.id}>{getUsageLabel(option)}</option>)}
            </select>
          </div>
        </div>
        <div className='mt-3 flex flex-wrap gap-2'>
          <Button type='submit' size='small' iconId='fr-icon-search-line'>Rechercher</Button>
          {(query || usage || filters.q || filters.usageId) && <Button type='button' priority='secondary' size='small' iconId='fr-icon-refresh-line' onClick={() => {
            setQuery('')
            setUsage('')
            if (filters.q || filters.usageId) navigate({q: '', usageId: '', page: 1})
          }}>Réinitialiser</Button>}
        </div>
      </fieldset>
    </form>
    <div aria-busy={pending}>
      <DeclarationResultsToolbar isLoading={pending} itemsLength={data.points.length} pagination={pagination} onPageChange={changePage}
        onPageSizeChange={pageSize => navigate({pageSize, page: 1})} resultsRef={resultsRef} pageSizeId='missing-points-page-size'
        itemLabel='point' paginationLabel='Pagination des points' />
      {pending ? <p className='border border-gray-200 bg-white p-5 text-sm' role='status'>Chargement des points…</p>
        : total > 0 ? (
          <div className='border border-gray-300 bg-white'>
            <div aria-hidden='true' className={`hidden gap-4 border-b border-gray-200 bg-gray-50 px-4 py-2 text-xs font-semibold uppercase text-gray-600 md:grid ${grid}`}>
              <span>Point</span><span>Commune</span><span>Préleveurs et établissements</span><span>Usage</span>
            </div>
            <ul className='m-0 list-none divide-y divide-gray-200 p-0' aria-label='Points sans déclaration'>
              {data.points.map(point => <PointRow key={point.id} point={point} returnTo={currentHref} />)}
            </ul>
          </div>
        ) : <p ref={emptyRef} tabIndex={-1} className='border border-gray-200 bg-white p-5 text-sm' role='status'>
          {data.unfilteredTotal ? 'Aucun point ne correspond à ces filtres.' : 'Aucun point sans déclaration pour cette période et ce territoire.'}
        </p>}
      {pagination.totalPages > 1 && <DeclarationsPagination ariaLabel='Pagination de fin de liste des points' className='fr-mt-3w' disabled={pending} pagination={pagination} onPageChange={changePage} />}
    </div>
  </div>
}
