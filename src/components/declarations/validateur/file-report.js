'use client'

import {useMemo, useState} from 'react'

import {useHydrated} from '@/hook/use-hydrated.js'
import {getFileIssueLocation, groupFileIssues} from '@/lib/declaration-file-report.js'

const PAGE_SIZE = 20

function IssueGroup({group}) {
  const [offset, setOffset] = useState(0)
  const count = group.issues.length
  const lines = group.rows.size
  const entries = group.issues.slice(offset, offset + PAGE_SIZE)
  const grouped = group.occurrences > count
  const omitted = group.issues[0]?.code === 'ADDITIONAL_ISSUES'
  const quantity = grouped || omitted
    ? `${group.occurrences} occurrence${group.occurrences > 1 ? 's' : ''}${omitted ? '' : ' · Seule la première est détaillée'}`
    : lines > 0 && `${lines} ligne${lines > 1 ? 's' : ''}`
  const summary = [group.sheet, quantity].filter(Boolean).join(' · ')

  return (
    <li className='fr-text--sm fr-mb-1w break-words'>
      <strong className={group.warning ? 'text-[var(--text-default-warning)]' : 'text-[var(--text-default-error)]'}>
        {group.warning ? 'Avertissement' : 'Erreur'}
      </strong>
      {summary && <> · {summary}</>}
      <p className='fr-text--sm fr-mb-0'>{group.message}</p>
      <ul className='fr-raw-list'>
        {entries.map((issue, index) => {
          const label = [getFileIssueLocation(issue), issue.message !== group.message && issue.message].filter(Boolean).join(' · ')
          return label && <li className='fr-text--xs fr-mb-0' key={offset + index}>{label}</li>
        })}
      </ul>
      {count > PAGE_SIZE && (
        <div className='flex flex-wrap items-center gap-2'>
          <button type='button' className='fr-btn fr-btn--sm fr-btn--secondary' disabled={offset === 0} onClick={() => setOffset(offset - PAGE_SIZE)}>Précédent</button>
          <span role='status'>{offset + 1} à {offset + entries.length} sur {count}</span>
          <button type='button' className='fr-btn fr-btn--sm fr-btn--secondary' disabled={offset + entries.length >= count} onClick={() => setOffset(offset + PAGE_SIZE)}>Suivant</button>
        </div>
      )}
    </li>
  )
}

export default function FileReport({report, inline = false}) {
  const hydrated = useHydrated()
  const [expanded, setExpanded] = useState(false)
  const result = useMemo(() => Array.isArray(report?.errors) ? groupFileIssues(report.errors, report) : null, [report])
  if (!result) return null
  const {errorCount, warningCount, groups} = result
  const issues = groups.length > 0 && (inline || expanded) && (
    <ul className={inline ? 'fr-raw-list mt-4 divide-y divide-gray-200 [&>li]:py-3' : 'fr-raw-list'}>
      {groups.map(group => <IssueGroup key={group.key} group={group} />)}
    </ul>
  )
  return (
    <div className='mt-1 min-w-0'>
      <div className='flex flex-wrap items-center gap-2'>
        {errorCount > 0 && <span className='fr-badge fr-badge--sm fr-badge--error'>{errorCount} erreur{errorCount > 1 ? 's' : ''}</span>}
        {warningCount > 0 && <span className='fr-badge fr-badge--sm fr-badge--warning'>{warningCount} avertissement{warningCount > 1 ? 's' : ''}</span>}
        {!groups.length && <span className='fr-badge fr-badge--sm fr-badge--success'>Valide</span>}
      </div>
      {inline ? issues : groups.length > 0 && (
        <details inert={!hydrated} onToggle={event => setExpanded(event.currentTarget.open)}>
          <summary aria-disabled={!hydrated} className='fr-text--sm fr-mb-1w mt-1 cursor-pointer text-[#000091]'>Voir le détail</summary>
          {issues}
        </details>
      )}
    </div>
  )
}
