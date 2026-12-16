'use client'

import {
  useCallback, useEffect, useMemo, useRef, useState
} from 'react'

import {Alert} from '@codegouvfr/react-dsfr/Alert'
import {Button} from '@codegouvfr/react-dsfr/Button'
import moment from 'moment'
import 'moment/locale/fr'

import FileValidationResult from '@/components/declarations/validateur/file-validation-result.js'
import ReunionFileReports from '@/components/declarations/validateur/reunion-file-reports.js'
import ValidateurForm from '@/components/declarations/validateur/form.js'
import {createValidationError, getErrorMessage} from '@/lib/action-errors.js'
import {checkReunionFile, fileValidationError, getFileSelectionResult} from '@/lib/declaration-file-report.js'
import {REUNION_FILE_TYPES} from '@/lib/native-declaration.js'
import {createLocalSeriesRegistry} from '@/lib/local-series-registry.js'
import {getMyDeclarationSubmissionSuccessURL} from '@/lib/urls.js'
import {createDeclarationAction, validateDeclarationFileAction} from '@/server/actions/declarations.js'

moment.locale('fr')

const LOCAL_SERIES_PREFIX = 'local-validation:'
const TEMPLATE_DECLARATION_TYPE_CODE = 'template-file'

const computeValidationStatus = (errors = []) => {
  if (errors.some(error => error?.severity === 'error')) {
    return 'error'
  }

  if (errors.some(error => error?.severity === 'warning')) {
    return 'warning'
  }

  return 'success'
}

const normalizeSelectedFiles = selectedFilesOrFile => {
  if (!selectedFilesOrFile) {
    return []
  }

  if (Array.isArray(selectedFilesOrFile)) {
    return selectedFilesOrFile
  }

  if (typeof selectedFilesOrFile.length === 'number' && !selectedFilesOrFile.arrayBuffer) {
    return [...selectedFilesOrFile]
  }

  return [selectedFilesOrFile]
}

const getDisplayFileName = files => {
  if (!files?.length) {
    return ''
  }

  if (files.length === 1) {
    return files[0].name ?? 'Fichier sélectionné'
  }

  return `${files.length} fichiers sélectionnés : ${files.map(file => file.name).join(', ')}`
}

const buildUploadPayload = (files, declarationTypeCode) => {
  const selectedFiles = normalizeSelectedFiles(files)
  const normalizedDeclarationTypeCode = String(declarationTypeCode ?? '').trim().toLocaleLowerCase('fr-FR')

  if (!normalizedDeclarationTypeCode) {
    throw createValidationError('Type de déclaration manquant.')
  }

  if (selectedFiles.length === 0) {
    throw createValidationError('Fichier manquant.')
  }

  return {
    files: selectedFiles,
    fileTypes: selectedFiles.map(() => normalizedDeclarationTypeCode)
  }
}

const validateTemplateFiles = async files => {
  const errors = []
  const {extractTemplateFile} = await import('@/lib/template-file-parser/index.js')

  for (const selectedFile of files) {
    try {

      const buffer = await selectedFile.arrayBuffer()

      const result = await extractTemplateFile(buffer)
      const fileErrors = Array.isArray(result?.errors) ? result.errors : []

      errors.push(
        ...fileErrors.map(error => ({
          ...error,
          message: `[${selectedFile.name}] ${error.message || 'Erreur non spécifiée'}`
        }))
      )
    } catch (error) {
      console.error('Erreur lors de la validation du fichier:', error)
      errors.push({
        message: `[${selectedFile.name}] Une erreur est survenue lors de la validation du fichier.`,
        severity: 'error'
      })
    }
  }

  return {
    errors,
    validationStatus: computeValidationStatus(errors)
  }
}

const validateFiles = async (files, declarationTypeCode) => {
  if (declarationTypeCode === TEMPLATE_DECLARATION_TYPE_CODE) {
    return validateTemplateFiles(files)
  }

  return {
    errors: [],
    validationStatus: 'success'
  }
}

async function validateReunionFile(file, type) {
  const issue = checkReunionFile(file)
  if (issue) return issue
  try {
    const result = await validateDeclarationFileAction(type, file)
    return result?.success ? result.data : fileValidationError(getErrorMessage(result))
  } catch (error) {
    return fileValidationError(getErrorMessage(error))
  }
}

function getReunionValidationResult(files, reports) {
  // The Next.js request limit also applies to the combined multipart submission.
  let selectionError = null
  if (files.length > 50) {
    selectionError = 'Une déclaration peut contenir jusqu’à 50 fichiers. Retirez des fichiers avant de soumettre.'
  } else if (files.reduce((bytes, file) => bytes + file.size, 0) >= 50 * 1024 * 1024) {
    selectionError = 'L’ensemble des fichiers dépasse la limite d’un envoi. Répartissez les fichiers entre plusieurs déclarations.'
  }
  return {reports, selectionError, validationStatus: getFileSelectionResult(reports)}
}

function getUnavailableDeclarationAlertProps({
  allowedDeclarationTypes
}) {
  if (allowedDeclarationTypes.length === 0) {
    return {
      severity: 'info',
      title: 'Aucun type de déclaration disponible',
      description: 'Votre compte déclarant n’est actuellement autorisé à déposer aucun type de déclaration par fichier.'
    }
  }

  return null
}

const NewDeclarationForm = ({allowedDeclarationTypes = [], isSubmitting, setIsSubmitting}) => {
  const initialDeclarationTypeCode = allowedDeclarationTypes.length === 1
    ? allowedDeclarationTypes[0].code
    : ''
  const [declarationTypeCode, setDeclarationTypeCode] = useState(initialDeclarationTypeCode)
  const [files, setFiles] = useState([])
  const [isLoading, setIsLoading] = useState(false)
  const [validationResult, setValidationResult] = useState(null)
  const [comment, setComment] = useState('')

  const inputRef = useRef(null)
  const validationRun = useRef(0)
  const submitLock = useRef(false)
  const [submitResult, setSubmitResult] = useState(null)

  const registryRef = useRef(createLocalSeriesRegistry())

  const selectedDeclarationType = useMemo(
    () => allowedDeclarationTypes.find(type => type.code === declarationTypeCode) ?? null,
    [allowedDeclarationTypes, declarationTypeCode]
  )

  useEffect(() => () => {
    validationRun.current++
  }, [])

  const resetFileForm = useCallback(() => {
    validationRun.current++
    if (inputRef.current) inputRef.current.value = ''
    setIsLoading(false)
    setFiles([])
    setValidationResult(null)
    setSubmitResult(null)

    registryRef.current.clear(LOCAL_SERIES_PREFIX)
  }, [])

  const resetForm = useCallback(() => {
    resetFileForm()
    setComment('')
    setDeclarationTypeCode(initialDeclarationTypeCode)
  }, [initialDeclarationTypeCode, resetFileForm])

  const handleDeclarationTypeChange = useCallback(value => {
    setDeclarationTypeCode(value)
    resetFileForm()
  }, [resetFileForm])

  const updateFileInput = nextFiles => {
    const transfer = new DataTransfer()
    for (const file of nextFiles) transfer.items.add(file)
    inputRef.current.files = transfer.files
  }

  const removeFile = index => {
    const remaining = files.filter((_, position) => position !== index)
    if (!remaining.length) {
      resetFileForm()
    } else {
      updateFileInput(remaining)
      setFiles(remaining)
      setSubmitResult(null)
      setValidationResult(getReunionValidationResult(remaining, validationResult.reports.filter((_, position) => position !== index)))
    }
    inputRef.current?.focus()
  }

  const submit = async selectedFilesOrFile => {
    const run = ++validationRun.current
    const incoming = normalizeSelectedFiles(selectedFilesOrFile)
    const reunion = REUNION_FILE_TYPES.has(declarationTypeCode)
    const selectedFiles = reunion ? [...files, ...incoming] : incoming

    setFiles(selectedFiles)
    setIsLoading(true)
    setSubmitResult(null)

    try {
      if (!declarationTypeCode) {
        throw createValidationError('Sélectionne un type de déclaration avant d’ajouter des fichiers.')
      }

      if (selectedFiles.length === 0) {
        throw createValidationError('Aucun fichier sélectionné.')
      }

      if (reunion) {
        if (files.length > 0) updateFileInput(selectedFiles)
        const reports = [...(validationResult?.reports ?? []), ...incoming.map(() => null)]
        setValidationResult(getReunionValidationResult(selectedFiles, [...reports]))
        // Validate sequentially and keep each report bound to the exact File object.
        for (const [index, file] of incoming.entries()) {
          const report = await validateReunionFile(file, declarationTypeCode)
          if (validationRun.current !== run) return
          reports[files.length + index] = report
          setValidationResult(getReunionValidationResult(selectedFiles, [...reports]))
        }
      } else {
        const result = await validateFiles(selectedFiles, declarationTypeCode)
        if (validationRun.current === run) setValidationResult(result)
      }
    } catch (error) {
      console.error(error)
      registryRef.current.clear(LOCAL_SERIES_PREFIX)
      setValidationResult({
        errors: [
          {
            message: getErrorMessage(error),
            severity: 'error'
          }
        ],
        validationStatus: 'error'
      })
    } finally {
      if (validationRun.current === run) setIsLoading(false)
    }
  }

  const canSubmitDeclaration
    = !isLoading
      && !isSubmitting
      && Boolean(declarationTypeCode)
      && files.length > 0
      && !validationResult?.selectionError
      && ['success', 'warning'].includes(validationResult?.validationStatus)

  const submitDeclaration = useCallback(async () => {
    if (!canSubmitDeclaration || submitLock.current) return
    submitLock.current = true
    setIsSubmitting(true)
    setSubmitResult(null)

    try {
      if (files.length === 0) {
        throw createValidationError('Aucun fichier à soumettre.')
      }

      if (!selectedDeclarationType) {
        throw createValidationError('Type de déclaration non autorisé ou indisponible.')
      }

      if (!validationResult || validationResult.validationStatus === 'error') {
        throw createValidationError('La sélection n’est pas valide. Corrige les erreurs avant de soumettre.')
      }

      const {files: filesToUpload, fileTypes} = buildUploadPayload(files, selectedDeclarationType.code)

      const result = await createDeclarationAction({
        type: selectedDeclarationType.code,
        files: filesToUpload,
        fileTypes,
        comment
      })

      if (!result?.success) {
        throw result
      }

      if (!result?.data?.data?.id) {
        throw {code: 'INVALID_RESPONSE'}
      }

      setSubmitResult({
        status: 'success',
        message: 'Ouverture du suivi de votre déclaration…'
      })

      window.location.replace(getMyDeclarationSubmissionSuccessURL(result.data.data))
    } catch (error) {
      console.error(error)
      setSubmitResult({
        status: 'error',
        message: getErrorMessage(error)
      })
      submitLock.current = false
      setIsSubmitting(false)
    }
  }, [canSubmitDeclaration, files, selectedDeclarationType, validationResult, comment, setIsSubmitting])

  const unavailableAlertProps = getUnavailableDeclarationAlertProps({
    allowedDeclarationTypes
  })

  if (unavailableAlertProps) {
    return <Alert {...unavailableAlertProps} />
  }

  return (
    <>
      <fieldset disabled={isSubmitting} className='m-0 min-w-0 border-0 p-0 fr-mt-2w fr-mb-2w'>
        <ValidateurForm
          allowedDeclarationTypes={allowedDeclarationTypes}
          comment={comment}
          isLoading={isLoading}
          inputRef={inputRef}
          resetForm={resetFileForm}
          selectedDeclarationTypeCode={declarationTypeCode}
          handleSubmit={submit}
          onCommentChange={setComment}
          onDeclarationTypeChange={handleDeclarationTypeChange}
        />
      </fieldset>

      {validationResult && files.length > 0 && (
        <div className='fr-mt-2w fr-mb-2w'>
          <div aria-live='polite' aria-atomic='true'>
            {isSubmitting && (
              submitResult?.status === 'success'
                ? <Alert severity='success' title='Dépôt enregistré' description={submitResult.message} />
                : <Alert severity='info' title='Dépôt en cours' description='Gardez cette page ouverte pendant l’envoi et le contrôle antivirus. Après une période d’inactivité, ce contrôle peut prendre plus d’une minute.' />
            )}
            {!isSubmitting && !submitResult && !validationResult.reports && <FileValidationResult
              fileName={getDisplayFileName(files)}
              validationStatus={validationResult.validationStatus}
              errors={validationResult.errors}
            />}
          </div>
          {!isSubmitting && validationResult.reports && (
            <ReunionFileReports
              files={files}
              reports={validationResult.reports}
              status={validationResult.validationStatus}
              selectionError={validationResult.selectionError}
              onRemove={removeFile}
            />
          )}

          <div className='fr-mt-2w flex flex-wrap gap-2 items-center'>
            <Button
              priority='primary'
              disabled={!canSubmitDeclaration}
              onClick={submitDeclaration}
            >
              {isSubmitting ? 'Soumission...' : 'Soumettre la déclaration'}
            </Button>

            <Button
              priority='secondary'
              disabled={isLoading || isSubmitting}
              onClick={resetForm}
            >
              Réinitialiser
            </Button>
          </div>

          {submitResult?.status === 'error' && (
            <Alert
              severity='error'
              title='Soumission impossible'
              description={submitResult.message}
            />
          )}
        </div>
      )}
    </>
  )
}

export default NewDeclarationForm
