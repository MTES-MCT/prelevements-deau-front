'use client'

import {useCallback, useState} from 'react'

import {Input} from '@codegouvfr/react-dsfr/Input'
import {Select} from '@codegouvfr/react-dsfr/Select'
import {Tag} from '@codegouvfr/react-dsfr/Tag'
import {Upload} from '@codegouvfr/react-dsfr/Upload'

import DeclarationTemplateDownload from '@/components/declarations/declaration-template-download.js'
import {MAX_DECLARATION_FILE_BYTES} from '@/lib/declaration-file-report.js'
import {REUNION_FILE_TYPES} from '@/lib/native-declaration.js'

import styles from './form.module.css'

const MAX_FILE_SIZE_MB = 50
const SPREADSHEET_ACCEPT = '.xlsx, .xls, .ods, .csv'
const TEMPLATE_DECLARATION_TYPE_CODE = 'template-file'

const FileValidateurForm = ({
  allowedDeclarationTypes = [],
  comment = '',
  inputRef,
  isLoading,
  resetForm,
  selectedDeclarationTypeCode,
  onCommentChange,
  onDeclarationTypeChange,
  handleSubmit
}) => {
  const [fileInputError, setFileInputError] = useState(null)

  const selectedDeclarationType = allowedDeclarationTypes.find(
    declarationType => declarationType.code === selectedDeclarationTypeCode
  )
  const canDownloadTemplate = allowedDeclarationTypes.some(
    declarationType => declarationType.code === TEMPLATE_DECLARATION_TYPE_CODE
  )

  const inputError = fileInputError || (selectedDeclarationTypeCode
    ? null
    : 'Sélectionner d’abord un type de déclaration.')

  const handleFileChange = useCallback(event => {
    const selectedFiles = [...(event.target.files ?? [])]

    if (selectedFiles.length === 0) {
      return
    }

    if (REUNION_FILE_TYPES.has(selectedDeclarationTypeCode)) {
      setFileInputError(null)
      handleSubmit(selectedFiles)
      return
    }
    const oversizedFile = selectedFiles.find(file => file.size > MAX_DECLARATION_FILE_BYTES)
    if (oversizedFile) {
      resetForm()
      setFileInputError(`Le fichier ${oversizedFile.name} dépasse la taille maximale autorisée (50 Mo).`)
      return
    }

    setFileInputError(null)
    handleSubmit(selectedFiles)
  }, [handleSubmit, resetForm, selectedDeclarationTypeCode])

  const handleDeclarationTypeChange = event => {
    setFileInputError(null)
    onDeclarationTypeChange?.(event.target.value)
  }

  return (
    <div className='flex flex-col gap-4'>
      {allowedDeclarationTypes.length === 1 ? (
        <div>
          <p className='fr-text--sm fr-mb-1w'>Type de fichier attendu</p>
          <Tag>{selectedDeclarationType?.name ?? selectedDeclarationTypeCode}</Tag>
        </div>
      ) : (
        <Select
          label='Type de fichier attendu *'
          nativeSelectProps={{
            disabled: isLoading,
            value: selectedDeclarationTypeCode,
            onChange: handleDeclarationTypeChange
          }}
        >
          <option disabled hidden value=''>
            Sélectionner un type de déclaration
          </option>
          {allowedDeclarationTypes.map(declarationType => (
            <option key={declarationType.code} value={declarationType.code}>
              {declarationType.name}
            </option>
          ))}
        </Select>
      )}

      <div className='fr-text--sm flex flex-col gap-1 text-gray-700'>
        <p className='fr-mb-0'>
          Vous pouvez déposer directement les fichiers issus de votre outil logiciel de gestion des prélèvements.
        </p>
        {canDownloadTemplate && (
          <p className='fr-mb-0'>
            Si vous n&apos;utilisez pas d&apos;outil logiciel, remplissez notre modèle de déclaration de volumes (format Excel) :{' '}
            <DeclarationTemplateDownload inline label='Télécharger le modèle' />
          </p>
        )}
        <p className='fr-mb-0'>Taille maximale : {MAX_FILE_SIZE_MB} Mo par fichier.</p>
      </div>

      <Upload
        multiple
        className={styles.upload}
        disabled={isLoading || !selectedDeclarationTypeCode}
        hint={REUNION_FILE_TYPES.has(selectedDeclarationTypeCode)
          ? 'Les fichiers XLSX, XLS ou ODS sont vérifiés dès leur ajout. Chaque nouvelle sélection complète la liste.'
          : 'Déposez un ou plusieurs fichiers du type sélectionné.'}
        state={inputError ? 'error' : 'default'}
        stateRelatedMessage={inputError}
        nativeInputProps={{
          ref: inputRef,
          onChange: handleFileChange,
          accept: REUNION_FILE_TYPES.has(selectedDeclarationTypeCode) ? '.xlsx, .xls, .ods' : SPREADSHEET_ACCEPT
        }}
      />

      <Input
        textArea
        label='Commentaire'
        nativeTextAreaProps={{
          value: comment,
          onChange: e => onCommentChange?.(e.target.value),
          rows: 3
        }}
        hintText='Facultatif'
      />
    </div>
  )
}

export default FileValidateurForm
