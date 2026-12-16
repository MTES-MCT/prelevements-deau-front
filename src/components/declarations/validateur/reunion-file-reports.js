import {Alert} from '@codegouvfr/react-dsfr/Alert'
import {Button} from '@codegouvfr/react-dsfr/Button'
import {CircularProgress} from '@mui/material'

import FileReport from './file-report.js'

export default function ReunionFileReports({files, reports, status, selectionError, onRemove}) {
  const pending = status === 'pending'
  const blocked = Boolean(selectionError) || status === 'error'
  return (
    <section aria-label='Vérification des fichiers'>
      <div role='status'>
        {pending ? (
          <div className='flex items-center gap-2'>
            <CircularProgress size={20} aria-hidden />
            Contrôle des fichiers en cours ({reports.filter(Boolean).length} sur {files.length})…
          </div>
        ) : (
          <Alert
            small
            severity={blocked ? 'error' : status === 'warning' ? 'warning' : 'success'}
            description={selectionError || (blocked
              ? 'Soumission impossible. Corrigez ou retirez les fichiers en erreur.'
              : status === 'warning'
                ? 'Vous pouvez soumettre la déclaration avec les avertissements.'
                : 'Les fichiers sont valides. Vous pouvez soumettre la déclaration.')}
          />
        )}
      </div>
      <p className='fr-text--sm fr-mt-2w fr-mb-1w'>
        Une erreur bloque la déclaration entière. Un avertissement signale un point à contrôler et accompagne le dépôt.
      </p>
      <ul className='fr-raw-list divide-y divide-gray-200 border border-gray-200'>
        {files.map((file, index) => (
          <li key={JSON.stringify([file.name, file.size, file.lastModified, index])} className='flex flex-wrap items-start justify-between gap-2 px-4 py-3'>
            <div className='min-w-0 flex-auto'>
              <strong className='break-all'>{file.name}</strong>
              {reports[index] && <FileReport report={reports[index]} />}
            </div>
            <Button
              type='button' priority='tertiary' size='small' iconId='fr-icon-delete-line'
              disabled={pending} nativeButtonProps={{'aria-label': `Retirer ${file.name}`}}
              onClick={() => onRemove(index)}
            >
              Retirer
            </Button>
          </li>
        ))}
      </ul>
    </section>
  )
}
