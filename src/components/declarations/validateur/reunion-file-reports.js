import {useEffect, useRef} from 'react'
import {Alert} from '@codegouvfr/react-dsfr/Alert'
import {Button} from '@codegouvfr/react-dsfr/Button'
import {CircularProgress} from '@mui/material'

import {getFileSelectionResult, reunionFileLabel} from '@/lib/declaration-file-report.js'

import FileReport from './file-report.js'

function FileProgress({completed, total, name}) {
  const count = `${completed} sur ${total}`
  return (
    <div className='mb-3'>
      <div className='mb-2 flex flex-wrap items-baseline justify-between gap-x-3'>
        <strong>{total === 1 ? 'Analyse du fichier' : 'Analyse des fichiers'}</strong>
        <span className='text-sm tabular-nums text-[var(--text-title-blue-france)]'>{count}</span>
      </div>
      <div
        role='progressbar'
        aria-label='Fichiers analysés'
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={completed}
        aria-valuetext={count}
        className='h-2 w-full overflow-hidden rounded-full bg-[var(--background-contrast-grey)]'
      >
        <div className='h-full bg-[var(--background-action-high-blue-france)]' style={{width: `${100 * completed / total}%`}} />
      </div>
      <span className='sr-only'>Analyse en cours pour {name}</span>
    </div>
  )
}

function analysisSummary(reports, status) {
  const total = reports.length
  if (status === 'error') {
    const failed = reports.filter(report => getFileSelectionResult([report]) === 'error').length
    const subject = failed === 1 ? 'le fichier' : `les ${failed} fichiers`
    return `${total > 1 ? `${total} fichiers analysés. ` : ''}Corrigez ou retirez ${subject} en erreur avant de soumettre la déclaration.`
  }
  if (status === 'warning') {
    const summary = total === 1 ? 'Fichier analysé.' : `${total} fichiers analysés.`
    return `${summary} Vous pouvez soumettre la déclaration avec les avertissements.`
  }
  const summary = total === 1 ? 'Le fichier est valide.' : `Les ${total} fichiers sont valides.`
  return `${summary} Vous pouvez soumettre la déclaration.`
}

export default function ReunionFileReports({files, reports, status, selectionError, onRemove}) {
  const pending = !selectionError && status === 'pending'
  const current = pending ? reports.findIndex(report => !Array.isArray(report?.errors)) : -1
  const completed = reports.filter(report => Array.isArray(report?.errors)).length
  const names = files.map(file => reunionFileLabel(file.name))
  const blocked = Boolean(selectionError) || status === 'error'
  const list = useRef(null)
  const active = useRef(null)

  // Keep the current row in view for large batches without moving the page or keyboard focus.
  useEffect(() => {
    const container = list.current
    const row = active.current
    if (!container) return
    if (!row) {
      container.scrollTop = 0
      return
    }
    const bounds = container.getBoundingClientRect()
    const {bottom, top} = row.getBoundingClientRect()
    if (bottom > bounds.bottom) container.scrollTop += bottom - bounds.bottom
    else if (top < bounds.top) container.scrollTop += top - bounds.top
  }, [current])

  return (
    <section aria-label='Vérification des fichiers'>
      <div role='status' aria-atomic='true'>
        {pending ? (
          <FileProgress completed={completed} total={files.length} name={names[current]} />
        ) : (
          <Alert
            small
            className='fr-mb-2w'
            severity={blocked ? 'error' : status === 'warning' ? 'warning' : 'success'}
            description={selectionError || analysisSummary(reports, status)}
          />
        )}
      </div>
      <ul ref={list} className='fr-raw-list max-h-96 overflow-y-auto divide-y divide-gray-200 border border-gray-200'>
        {files.map((file, index) => {
          const checking = index === current
          return (
            <li
              key={JSON.stringify([file.name, file.size, file.lastModified, index])}
              ref={checking ? active : null}
              aria-current={checking || undefined}
              className={`flex items-start justify-between gap-2 px-3 py-3 sm:px-4 ${checking ? 'bg-[var(--background-alt-blue-france)]' : ''}`}
            >
              <div className='min-w-0 flex-auto'>
                <div className='flex items-start gap-2 text-sm font-medium'>
                  {checking && <CircularProgress size={16} aria-hidden color='inherit' className='mt-0.5 shrink-0 text-[var(--text-title-blue-france)]' />}
                  <span className='[overflow-wrap:anywhere]'>{names[index]}</span>
                </div>
                {reports[index] ? <FileReport report={reports[index]} /> : (
                  <span className={`fr-badge fr-badge--sm fr-badge--no-icon mt-1 ${checking ? 'fr-badge--info' : ''}`}>
                    {selectionError ? 'Non vérifié' : checking ? 'En cours' : 'En attente'}
                  </span>
                )}
              </div>
              {!pending && (
                <Button
                  type='button' priority='tertiary no outline' size='small' iconId='fr-icon-delete-line'
                  className='shrink-0'
                  nativeButtonProps={{'aria-label': `Retirer ${names[index]}`}}
                  onClick={() => onRemove(index)}
                >
                  Retirer
                </Button>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
