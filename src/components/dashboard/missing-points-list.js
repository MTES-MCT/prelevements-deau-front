'use client'

import {useEffect, useRef, useState, useTransition} from 'react'
import {useRouter} from 'next/navigation'
import {Button} from '@codegouvfr/react-dsfr/Button'

import MissingPointsPeriodFilter from '@/components/dashboard/missing-points-period-filter.js'
import MissingPointsTable from '@/components/dashboard/missing-points-table.js'
import {DeclarationResultsToolbar, DeclarationsPagination} from '@/components/declarations/declaration-pagination.js'
import {buildMissingPointsSearch, MISSING_POINT_SEARCH_MAX_LENGTH} from '@/lib/dashboard-api.js'
import {getUsageLabel} from '@/lib/water-uses.js'

const listPath = '/tableau-de-bord/points-sans-declaration'

export default function MissingPointsList({data, filters, latestPeriod}) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [hydrated, setHydrated] = useState(false)
  useEffect(() => { setHydrated(true) }, [])
  const [query, setQuery] = useState(filters.q ?? '')
  const [usage, setUsage] = useState(filters.usageId ?? '')
  const [knownUsages, setKnownUsages] = useState({})
  const usageOptions = data.usageOptions ?? []
  const absentUsage = usage && !usageOptions.some(option => option.id === usage)
  useEffect(() => {
    if (data.usageOptions?.length) {
      const labels = Object.fromEntries(data.usageOptions.map(option => [option.id, getUsageLabel(option)]))
      setKnownUsages(previous => ({...previous, ...labels}))
    }
  }, [data.usageOptions])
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
  const applyFilters = (form, q, usageId) => {
    const values = new FormData(form)
    const year = String(Number(values.get('periodYear'))).padStart(4, '0')
    const part = values.get('periodPart')
    if (!part) return
    const period = `${year}-${filters.periodType === 'week' ? 'W' : ''}${part}`
    navigate({period, q, usageId, page: 1})
  }
  const submit = event => {
    event.preventDefault()
    applyFilters(event.currentTarget, query.trim(), usage)
  }

  return <div className='flex flex-col gap-3'>
    <form className='border border-gray-200 bg-white px-4 py-3' aria-label='Filtres des points sans déclaration' onSubmit={submit}>
      <fieldset disabled={pending || !hydrated} className='m-0 min-w-0 border-0 p-0'>
        <legend className='sr-only'>Filtres des points sans déclaration</legend>
        <div className='grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_minmax(0,1.15fr)_6.5rem_minmax(0,1.2fr)] sm:items-end'>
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
              {absentUsage && <option value={usage}>{knownUsages[usage] || 'Usage sélectionné'} – aucun point sans déclaration</option>}
              {usageOptions.map(option => <option key={option.id} value={option.id}>{getUsageLabel(option)}</option>)}
            </select>
          </div>
          <MissingPointsPeriodFilter key={currentHref} type={filters.periodType} period={filters.period} latestPeriod={latestPeriod} />
        </div>
        <div className='mt-3 flex flex-wrap gap-2'>
          <Button type='submit' size='small' iconId='fr-icon-search-line'>Rechercher</Button>
          {(query || usage || filters.q || filters.usageId) && <Button type='button' priority='secondary' size='small' iconId='fr-icon-refresh-line' onClick={event => {
            const form = event.currentTarget.form
            if (!form.reportValidity()) return
            setQuery('')
            setUsage('')
            applyFilters(form, '', '')
          }}>Effacer la recherche et l’usage</Button>}
        </div>
      </fieldset>
    </form>
    <div aria-busy={pending}>
      <DeclarationResultsToolbar isLoading={pending} itemsLength={data.points.length} pagination={pagination} onPageChange={changePage}
        onPageSizeChange={pageSize => navigate({pageSize, page: 1})} resultsRef={resultsRef} pageSizeId='missing-points-page-size'
        itemLabel='point' paginationLabel='Pagination des points' />
      {pending ? <p className='border border-gray-200 bg-white p-5 text-sm' role='status'>Chargement des points…</p>
        : total > 0 ? (
          <MissingPointsTable points={data.points} returnTo={currentHref} />
        ) : <p ref={emptyRef} tabIndex={-1} className='border border-gray-200 bg-white p-5 text-sm' role='status'>
          {data.unfilteredTotal ? 'Aucun point ne correspond à ces filtres.' : 'Aucun point sans déclaration pour cette période et ce territoire.'}
        </p>}
      {pagination.totalPages > 1 && <DeclarationsPagination ariaLabel='Pagination de fin de liste des points' className='fr-mt-3w' disabled={pending} pagination={pagination} onPageChange={changePage} />}
    </div>
  </div>
}
