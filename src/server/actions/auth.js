'use server'

import {
  fetchJSON,
  withErrorHandling
} from '@/server/api-wrapper.js'
import {requestMagicLink, resendMagicLink} from '@/server/auth.js'

export async function requestMagicLinkAction(email) {
  try {
    return await requestMagicLink(email)
  } catch {
    return {success: false, message: 'Impossible de contacter le serveur'}
  }
}

export async function resendMagicLinkAction(id) {
  try {
    return await resendMagicLink(id)
  } catch {
    return {success: false, message: 'Impossible de contacter le serveur'}
  }
}

export async function logoutAction() {
  return withErrorHandling(
    async () => fetchJSON('auth/logout', {method: 'POST'}),
    {redirectOnUnauthorized: false}
  )
}

export async function startImpersonationAction(userId) {
  return withErrorHandling(async () => fetchJSON('api/admin/impersonations', {
    method: 'POST',
    body: {userId}
  }))
}

export async function stopImpersonationAction() {
  return withErrorHandling(async () => fetchJSON('api/auth/impersonation', {
    method: 'DELETE'
  }))
}

export async function getPreleveurProfilesAction() {
  return withErrorHandling(async () => fetchJSON('auth/preleveurs'))
}

export async function selectPreleveurProfileAction(preleveurId) {
  return withErrorHandling(async () => fetchJSON('auth/preleveurs/select', {
    method: 'POST',
    body: {preleveurId}
  }), {forbiddenOnAccessDenied: false, redirectOnUnauthorized: false})
}
