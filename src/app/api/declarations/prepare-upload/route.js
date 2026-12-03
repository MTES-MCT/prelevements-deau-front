import {authenticatedFetch} from '@/server/api-wrapper.js'

export async function POST(request) {
  // A cross-origin HTML form must not be able to start the private scanner.
  if (request.headers.get('x-requested-with') !== 'XMLHttpRequest') {
    return new Response(null, {status: 403})
  }

  try {
    const response = await authenticatedFetch('api/declarations/prepare-upload', {
      method: 'POST',
      signal: request.signal
    })
    return new Response(null, {status: response.status})
  } catch (error) {
    return new Response(null, {status: error.code === 401 ? 401 : 503})
  }
}
