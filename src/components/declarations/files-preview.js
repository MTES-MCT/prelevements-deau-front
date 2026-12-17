'use client'

import {useId, useRef, useState} from 'react'
import {Dialog, DialogContent} from '@mui/material'

import {ColumnDetails} from '@/components/declarations/native-point-data.js'
import FileReport from '@/components/declarations/validateur/file-report.js'
import {useHydrated} from '@/hook/use-hydrated.js'
import {getFileSelectionResult, reunionFileLabel} from '@/lib/declaration-file-report.js'
import {getDeclarationTypeLabel} from '@/lib/declaration-types.js'

const states = {
  success: ['Valide', 'fr-badge--success'],
  error: ['Erreur', 'fr-badge--error'],
  warning: ['Avertissement', 'fr-badge--warning']
}

const fileLabel = (file, declarationType) => file.filename
  ? reunionFileLabel(file.filename)
  : getDeclarationTypeLabel(file.type, declarationType)

export function FileDownload({file, declarationType, compact = true}) {
  const name = fileLabel(file, declarationType)
  if (!file.url) return <span className='break-all'>{name}</span>
  return (
    <a download href={file.url} className={compact
      ? 'fr-link fr-link--sm fr-icon-download-line fr-link--icon-left max-w-full break-all'
      : 'break-all'}>
      {name}
    </a>
  )
}

export default function FileOverview({files, declarationType}) {
  const id = useId()
  const hydrated = useHydrated()
  const [filter, setFilter] = useState('')
  const [search, setSearch] = useState('')
  const [selectedId, setSelectedId] = useState(null)
  const scroll = useRef(null)
  const saved = useRef(0)
  const title = useRef(null)
  const entries = files.map(file => ({
    file, name: fileLabel(file, declarationType),
    status: getFileSelectionResult([file.validationReport]),
    missing: file.nativeColumns?.filter(column => column.hasValues === false) ?? []
  }))
  const selected = entries.find(entry => entry.file.id === selectedId)
  const errors = entries.filter(entry => entry.status === 'error').length
  const warnings = entries.filter(entry => entry.status === 'warning').length
  const valid = entries.filter(entry => entry.status === 'success').length
  const unreported = entries.length - errors - warnings - valid
  const filters = [
    ['all', `Tous (${files.length})`],
    ...(errors || valid || warnings ? [['error', `Avec erreurs (${errors})`]] : []),
    ...(warnings ? [['warning', `Avertissements (${warnings})`]] : []),
    ...(errors || valid || warnings ? [['success', `Valides (${valid})`]] : []),
    ...(unreported && unreported < files.length ? [['pending', `Sans rapport (${unreported})`]] : [])
  ]
  const query = search.trim().toLowerCase()
  const visible = entries.filter(entry => (filter === 'all' || filter === entry.status) && entry.name.toLowerCase().includes(query))

  function open(value) {
    setSearch('')
    setFilter(value)
    setSelectedId(null)
  }

  function showFile(file) {
    if (file) saved.current = scroll.current.scrollTop
    setSelectedId(file?.id ?? null)
    requestAnimationFrame(() => {
      if (!scroll.current) return
      scroll.current.scrollTop = file ? 0 : saved.current
      title.current?.focus({preventScroll: true})
    })
  }

  return (
    <section className='min-w-0'>
      <h2 className='fr-text--xs fr-mb-2v font-semibold uppercase text-gray-500'>Fichiers ({files.length})</h2>
      <div className='flex flex-wrap items-center gap-x-4 gap-y-2'>
        <button type='button' disabled={!hydrated} className='fr-btn fr-btn--sm fr-btn--secondary fr-btn--icon-left fr-icon-file-line' onClick={() => open('all')}>
          Voir les {files.length} fichiers
        </button>
        {valid > 0 && <span className='fr-badge fr-badge--sm fr-badge--success'>{valid} valide{valid > 1 ? 's' : ''}</span>}
        {errors > 0 && (
          <button type='button' disabled={!hydrated} className='fr-link fr-link--sm fr-icon-error-warning-line fr-link--icon-left' style={{color: 'var(--text-default-error)'}} onClick={() => open('error')}>
            Voir {errors === 1 ? 'le fichier' : `les ${errors} fichiers`} avec erreurs
          </button>
        )}
        {warnings > 0 && <button type='button' disabled={!hydrated} className='fr-link fr-link--sm' onClick={() => open('warning')}>{warnings} avec avertissements</button>}
      </div>
      <Dialog open={Boolean(filter)} onClose={() => open('')} aria-labelledby={id} maxWidth='md' fullWidth
        slotProps={{paper: {sx: {borderRadius: 0, minWidth: 0, margin: {xs: '10px', sm: '32px'}, width: {xs: 'calc(100% - 20px)', sm: '100%'}}}}}>
        <div className='flex items-center justify-between gap-2 px-4 pt-3 sm:px-6'>
          {selected ? <button type='button' className='fr-link fr-link--sm fr-icon-arrow-left-line fr-link--icon-left' onClick={() => showFile(null)}>Retour aux fichiers</button> : <span />}
          <button type='button' className='fr-btn fr-btn--sm fr-btn--tertiary-no-outline fr-icon-close-line fr-btn--icon-right' onClick={() => open('')}>Fermer</button>
        </div>
        <div className='px-4 pb-4 sm:px-6'>
          <h2 id={id} ref={title} tabIndex={-1} className='fr-h4 fr-mb-1w outline-none'>
            {selected ? selected.status === 'pending' ? 'Colonnes du fichier' : 'Rapport du fichier' : 'Fichiers de la déclaration'}
          </h2>
          {selected ? <FileDownload file={selected.file} declarationType={declarationType} /> : (
            <div className='mt-3 flex flex-wrap items-center justify-between gap-3'>
              {filters.length > 1 && (
                <div role='group' aria-label='Filtrer par résultat' className='flex flex-wrap gap-2'>
                  {filters.map(([key, text]) => (
                    <button key={key} type='button' className='fr-tag fr-tag--sm' aria-pressed={filter === key} onClick={() => setFilter(key)}>{text}</button>
                  ))}
                </div>
              )}
              <input aria-label='Rechercher un fichier' type='search' className='fr-input sm:max-w-72' placeholder='Nom ou numéro du point' value={search} onChange={event => setSearch(event.target.value)} />
            </div>
          )}
        </div>
        <DialogContent ref={scroll} dividers sx={{padding: {xs: '0 16px', sm: '0 24px'}, height: '52vh'}}>
          {selected ? (
            <div className='py-4'>
              <FileReport report={selected.file.validationReport} inline />
              {selected.missing.length > 0 && (
                <section>
                  <h3 className='fr-h6 fr-mt-3w fr-mb-1w'>Colonnes sans mesure ({selected.missing.length})</h3>
                  {selected.missing.map(column => <ColumnDetails key={column.sheet + column.column} column={column} />)}
                </section>
              )}
            </div>
          ) : (
            <>
              {!visible.length && <p className='py-4' role='status'>Aucun fichier ne correspond à la recherche.</p>}
              <ul className='fr-raw-list divide-y divide-gray-200'>
                {visible.map(({file, name, status, missing}) => {
                  const badge = states[status]
                  const action = badge ? 'Rapport' : missing.length ? 'Colonnes' : null
                  return (
                    <li key={file.id} className='grid min-w-0 grid-cols-[1fr_auto] items-center gap-x-4 gap-y-2 py-3 md:grid-cols-[minmax(0,1fr)_9rem_6rem]'>
                      <div className='col-span-2 min-w-0 md:col-span-1'><FileDownload file={file} declarationType={declarationType} /></div>
                      <div>{badge
                        ? <span className={'fr-badge fr-badge--sm ' + badge[1]}>{badge[0]}</span>
                        : <span className='text-sm text-gray-600'>Sans rapport</span>}
                      </div>
                      {action && (
                        <button type='button' aria-label={action + ' de ' + name} className='fr-link fr-link--sm fr-icon-arrow-right-line fr-link--icon-right justify-self-end' onClick={() => showFile(file)}>
                          {action}
                        </button>
                      )}
                    </li>
                  )
                })}
              </ul>
            </>
          )}
        </DialogContent>
        {!selected && <div className='px-6 py-3 text-sm text-gray-600' role='status'>{visible.length} fichier{visible.length > 1 ? 's' : ''} sur {files.length}</div>}
      </Dialog>
    </section>
  )
}
