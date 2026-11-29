const waitForRetry = delay => new Promise(resolve => {
  setTimeout(resolve, delay)
})

export async function uploadWithAntivirusRetry(upload, {signal, onWaiting, wait = waitForRetry, now = Date.now}) {
  const deadline = now() + 180_000
  for (let attempt = 1; attempt <= 9; attempt++) {
    signal.throwIfAborted()
    // The API must confirm that no file was stored before a retry can start.
    // eslint-disable-next-line no-await-in-loop
    const response = await upload()
    if (response.success !== false || response.code !== 503 || response.data?.errorCode !== 'ANTIVIRUS_UNAVAILABLE') {
      return response
    }

    const delay = Math.min(attempt * 5000, 20_000)
    if (attempt === 9 || now() + delay >= deadline) {
      break
    }

    onWaiting()
    // eslint-disable-next-line no-await-in-loop
    await wait(delay)
    if (now() >= deadline) {
      break
    }
  }

  throw new Error('L’antivirus est toujours indisponible. Votre fichier n’a pas été enregistré. Réessayez dans quelques minutes.')
}
