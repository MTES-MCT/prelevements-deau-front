'use server'

import {createValidationError} from '@/lib/action-errors.js'

import {revalidatePath} from 'next/cache'

import {REUNION_FILE_TYPES} from '@/lib/native-declaration.js'
import {checkReunionFile} from '@/lib/declaration-file-report.js'
import {WITHDRAWAL_PREVIEW_TIMEOUT_MS} from '@/lib/declaration.js'
import {buildDeclarationFeedSearchParams} from '@/lib/declaration-feed.js'
import {fetchJSON, withErrorHandling} from '@/server/api-wrapper.js'
import {cachePerRequest} from '@/server/request-cache.js'

const getCachedMyTelemetrySource = cachePerRequest(async sourceId => withErrorHandling(async () => {
  if (!sourceId) {
    throw createValidationError('sourceId est requis.')
  }

  return fetchJSON(`api/declarations/telemetry-sources/${sourceId}`)
}))

const getCachedDeclaration = cachePerRequest(async declarationId => withErrorHandling(async () => {
  if (!declarationId) {
    throw createValidationError('declarationId est requis.')
  }

  return fetchJSON(`api/declarations/${declarationId}`)
}))

export async function validateDeclarationFileAction(type, file) {
  return withErrorHandling(async () => {
    if (!REUNION_FILE_TYPES.has(type) || !(file instanceof File)) {
      throw createValidationError('Fichier ou format de déclaration incorrect.')
    }
    const error = checkReunionFile(file)
    if (error) return error

    const body = new FormData()
    body.append('type', type)
    body.append('files', file)
    body.append('fileTypes', type)
    const result = await fetchJSON('api/declarations/validate-files', {method: 'POST', body})
    const report = result?.data?.files?.[0]?.validationReport
    if (!result?.success || !Array.isArray(report?.errors)) throw {code: 'INVALID_RESPONSE'}
    return report
  }, {forbiddenOnAccessDenied: false})
}

export async function createDeclarationAction({
  type,
  declarantUserId,
  files = [],
  fileTypes = [],
  comment
} = {}) {
  return withErrorHandling(async () => {
    if (!Array.isArray(files) || files.length === 0) {
      throw createValidationError('Aucun fichier fourni.')
    }

    const normalizedType = (type || '').trim().toLocaleLowerCase('fr-FR')
    if (!normalizedType) {
      throw createValidationError('Type de déclaration requis.')
    }

    if (!Array.isArray(fileTypes) || fileTypes.length !== files.length) {
      throw createValidationError('fileTypes doit contenir exactement un type par fichier.')
    }

    const normalizedTypes = fileTypes.map(t => (t || '').trim().toLocaleLowerCase('fr-FR'))
    if (normalizedTypes.some(t => !t)) {
      throw createValidationError('Chaque fichier doit avoir un type non vide.')
    }

    if (normalizedTypes.some(t => t !== normalizedType)) {
      throw createValidationError('Tous les fichiers doivent être du type de déclaration sélectionné.')
    }

    const formData = new FormData()

    formData.append('type', normalizedType)

    if (declarantUserId) {
      formData.append('declarantUserId', declarantUserId)
    }

    if (typeof comment === 'string' && comment.trim()) {
      formData.append('comment', comment.trim())
    }

    for (const [i, file] of files.entries()) {
      formData.append('files', file)
      formData.append('fileTypes', normalizedTypes[i])
    }

    const data = await fetchJSON('api/declarations', {
      method: 'POST',
      body: formData
    })

    await revalidateDeclarationPaths(data?.data?.id)

    return data
  })
}

export async function getMyDeclarationsAction() {
  return withErrorHandling(async () => fetchJSON('api/declarations/me'))
}

export async function getMyDeclarationFeedAction(options = {}) {
  return withErrorHandling(async () => {
    const searchParameters = buildDeclarationFeedSearchParams(options)
    return fetchJSON(`api/declarations/me/feed?${searchParameters}`)
  })
}

export async function getReplayableDeclarationsAction() {
  return withErrorHandling(async () => fetchJSON('api/admin/declarations/replayable'))
}

export async function getMyTelemetrySourcesAction() {
  return withErrorHandling(async () => fetchJSON('api/declarations/me/telemetry-sources'))
}

export async function getMyTelemetrySourceAction(sourceId) {
  return getCachedMyTelemetrySource(sourceId)
}

export async function getAllowedDeclarationTypesAction({includePreleveurs = true} = {}) {
  const search = includePreleveurs ? '' : '?includePreleveurs=false'
  return withErrorHandling(async () => fetchJSON(`api/declarations/allowed-types${search}`))
}

export async function getQuickDeclarationContextAction({declarantUserId} = {}) {
  return withErrorHandling(async () => {
    const params = new URLSearchParams()

    if (declarantUserId) {
      params.set('declarantUserId', declarantUserId)
    }

    const query = params.toString()
    return fetchJSON(`api/declarations/quick/context${query ? `?${query}` : ''}`)
  })
}

function buildQuickDeclarationPayload({
  type,
  declarantUserId,
  measurementType,
  readingDate,
  periodStartDate,
  periodEndDate,
  entries = [],
  pointUsageNames = [],
  formExploitationIds,
  receiptRowOrder,
  previewToken,
  revision,
  comment
} = {}, editing = false) {
  const normalizedType = (type || '').trim().toLocaleLowerCase('fr-FR')
  const normalizedMeasurementType = measurementType || 'INDEX'

  if (!Array.isArray(entries) || (!editing && entries.length === 0)) {
    throw createValidationError('Aucune valeur saisie.')
  }

  const payload = {measurementType: normalizedMeasurementType, entries}
  if (!editing && Array.isArray(formExploitationIds)) payload.formExploitationIds = formExploitationIds
  if (editing && Array.isArray(receiptRowOrder)) payload.receiptRowOrder = receiptRowOrder
  if (previewToken) payload.previewToken = previewToken
  if (revision != null) payload.revision = revision

  if (normalizedMeasurementType === 'INDEX') {
    if (entries.some(entry => !(entry.readingDate || readingDate))) {
      throw createValidationError('Date de relevé requise.')
    }

    if (readingDate) payload.readingDate = readingDate
  } else {
    if (entries.some(entry => !(entry.periodStartDate || periodStartDate) || !(entry.periodEndDate || periodEndDate))) {
      throw createValidationError('Période requise.')
    }

    if (periodStartDate) payload.periodStartDate = periodStartDate
    if (periodEndDate) payload.periodEndDate = periodEndDate
  }

  if (normalizedType) {
    payload.type = normalizedType
  }

  if (declarantUserId) {
    payload.declarantUserId = declarantUserId
  }

  if (Array.isArray(pointUsageNames) && pointUsageNames.length > 0) {
    payload.pointUsageNames = pointUsageNames
  }

  if (typeof comment === 'string' && comment.trim()) {
    payload.comment = comment.trim()
  }

  return payload
}

export async function previewQuickDeclarationConflictsAction(payload) {
  return withErrorHandling(async () =>
    fetchJSON('api/declarations/quick/conflicts', {
      method: 'POST',
      body: buildQuickDeclarationPayload(payload)
    }))
}

export async function getEditableQuickDeclarationAction(declarationId) {
  return withErrorHandling(() => fetchJSON(`api/declarations/${encodeURIComponent(declarationId)}/quick`), {forbiddenOnAccessDenied: false})
}

export async function previewQuickDeclarationAction(payload, declarationId = null) {
  const base = declarationId ? `api/declarations/${encodeURIComponent(declarationId)}/quick` : 'api/declarations/quick'
  return withErrorHandling(() => fetchJSON(`${base}/preview`, {
    method: 'POST',
    body: buildQuickDeclarationPayload(payload, Boolean(declarationId))
  }), {forbiddenOnAccessDenied: false})
}

export async function updateQuickDeclarationAction(declarationId, payload) {
  return withErrorHandling(async () => {
    const data = await fetchJSON(`api/declarations/${encodeURIComponent(declarationId)}/quick`, {
      method: 'PATCH',
      body: buildQuickDeclarationPayload(payload, true)
    })
    await revalidateDeclarationPaths(declarationId)
    const sourceId = data?.data?.sourceId ?? data?.data?.source?.id
    if (sourceId) revalidatePath(`/declarations/${sourceId}`)
    return data
  }, {forbiddenOnAccessDenied: false})
}

export async function contactQuickDeclarationAction(body) {
  return withErrorHandling(() => fetchJSON('api/declarations/quick/contact', {method: 'POST', body}), {forbiddenOnAccessDenied: false})
}

export async function createQuickDeclarationAction(payload) {
  return withErrorHandling(async () => {
    const data = await fetchJSON('api/declarations/quick', {
      method: 'POST',
      body: buildQuickDeclarationPayload(payload)
    })

    await revalidateDeclarationPaths(data?.data?.id)

    return data
  })
}

export async function getDeclarationAction(declarationId) {
  return getCachedDeclaration(declarationId)
}

export async function getAvailablePointsPrelevementsForDeclarationAction(declarationId) {
  return withErrorHandling(async () => {
    if (!declarationId) {
      throw createValidationError('declarationId est requis.')
    }

    return fetchJSON(`api/declarations/${declarationId}/available-points-prelevements`)
  })
}

export async function reconcileDeclarationChunkAction({
  declarationId,
  sourceId,
  chunkId,
  pointPrelevementId,
  exploitationId
} = {}) {
  return withErrorHandling(async () => {
    if (!declarationId) {
      throw createValidationError('declarationId est requis.')
    }

    if (!chunkId) {
      throw createValidationError('chunkId est requis.')
    }

    if (pointPrelevementId === undefined) {
      throw createValidationError('pointPrelevementId est requis.')
    }

    const data = await fetchJSON(`api/declarations/${declarationId}/chunks/${chunkId}/reconcile`, {
      method: 'POST',
      body: {
        pointPrelevementId,
        ...(exploitationId !== undefined ? {exploitationId} : {})
      }
    })

    await revalidateDeclarationPaths(declarationId)
    if (sourceId) revalidatePath(`/declarations/${sourceId}`)

    return data
  })
}

function normalizeDeclarationActionInput(input) {
  if (typeof input === 'object' && input !== null) {
    return {
      declarationId: input.declarationId,
      sourceId: input.sourceId
    }
  }

  return {
    declarationId: input,
    sourceId: null
  }
}

export async function previewDeclarationWithdrawalAction(declarationId) {
  const signal = AbortSignal.timeout(WITHDRAWAL_PREVIEW_TIMEOUT_MS)
  const result = await withErrorHandling(() => fetchJSON(`api/declarations/${encodeURIComponent(declarationId)}/withdrawal/preview`, {
    method: 'POST', body: {}, signal
  }), {forbiddenOnAccessDenied: false})
  return !result.success && signal.aborted ? {...result, code: 504} : result
}

export async function withdrawDeclarationAction(declarationId, previewToken) {
  return withErrorHandling(async () => {
    const data = await fetchJSON(`api/declarations/${encodeURIComponent(declarationId)}`, {method: 'DELETE', body: {previewToken}})
    await revalidateDeclarationPaths(declarationId)
    return data
  }, {forbiddenOnAccessDenied: false})
}

export async function replayDeclarationAction(input) {
  return withErrorHandling(async () => {
    const {declarationId, sourceId} = normalizeDeclarationActionInput(input)

    if (!declarationId) {
      throw createValidationError('declarationId est requis.')
    }

    const data = await fetchJSON(`api/admin/declarations/${declarationId}/replay`, {
      method: 'POST'
    })

    await revalidateDeclarationPaths(declarationId)
    if (sourceId) {
      revalidatePath(`/declarations/${sourceId}`)
    }

    return data
  })
}

export async function requestDeclarationPointsChangeAction({
  declarationId,
  message
} = {}) {
  return withErrorHandling(async () => {
    if (!declarationId) {
      throw createValidationError('declarationId est requis.')
    }

    const normalizedMessage = String(message ?? '').trim()

    if (!normalizedMessage) {
      throw createValidationError('Le message est requis.')
    }

    return fetchJSON(`api/declarations/${declarationId}/points-change-request`, {
      method: 'POST',
      body: {
        message: normalizedMessage
      }
    })
  })
}

export async function revalidateDeclarationPaths(declarationId) {
  revalidatePath('/declarations')
  revalidatePath('/declarations/me')
  revalidatePath('/mes-declarations')

  if (declarationId) {
    revalidatePath(`/declarations/${declarationId}`)
    revalidatePath(`/mes-declarations/${declarationId}`)
  }
}

export async function verifyDeclarationAction({declarationId, sourceId, action, revision, note}) {
  return withErrorHandling(async () => {
    const response = await fetchJSON(`api/declarations/${encodeURIComponent(declarationId)}/verification`, {
      method: 'POST',
      body: {action, revision, note: note?.trim() || undefined}
    })
    await revalidateDeclarationPaths(declarationId)
    revalidatePath(`/declarations/${encodeURIComponent(sourceId)}`)
    return response
  }, {forbiddenOnAccessDenied: false})
}
