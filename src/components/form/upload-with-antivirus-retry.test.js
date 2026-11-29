import test from 'ava'

import {uploadWithAntivirusRetry} from './upload-with-antivirus-retry.js'

const unavailable = {success: false, code: 503, data: {errorCode: 'ANTIVIRUS_UNAVAILABLE'}}
const uploaded = {success: true, data: {_id: 'document'}}
const options = () => ({signal: new AbortController().signal, onWaiting() {}, async wait() {}})

test('retries only the upload after a confirmed pre-storage refusal', async t => {
  const responses = [unavailable, unavailable, uploaded]
  const delays = []
  let notices = 0
  const result = await uploadWithAntivirusRetry(() => responses.shift(), {
    ...options(),
    onWaiting: () => notices++,
    wait: delay => delays.push(delay)
  })
  t.is(result, uploaded)
  t.is(notices, 2)
  t.deepEqual(delays, [5000, 10_000])
})

test('does not repeat a successful upload, infection, proxy error or ambiguous failure', async t => {
  const responses = [uploaded, {success: false}, {success: false, code: 422}, {...unavailable, code: 504}, {success: false, code: 503}]
  const results = await Promise.all(responses.map(response => uploadWithAntivirusRetry(() => response, {
    ...options(), onWaiting: () => t.fail('Unexpected retry')
  })))
  t.deepEqual(results, responses)

  const networkError = new Error('Network error')
  await t.throwsAsync(() => uploadWithAntivirusRetry(() => Promise.reject(networkError), options()), {is: networkError})
})

test('keeps the number of attempts bounded and explains the final refusal', async t => {
  let attempts = 0
  await t.throwsAsync(() => uploadWithAntivirusRetry(() => {
    attempts++
    return unavailable
  }, options()), {message: /Votre fichier n’a pas été enregistré/})
  t.is(attempts, 9)
})

test('a browser tab resumed after the deadline does not resubmit', async t => {
  let elapsed = 0
  let attempts = 0
  await t.throwsAsync(() => uploadWithAntivirusRetry(() => {
    attempts++
    return unavailable
  }, {
    ...options(), now: () => elapsed, wait() {
      elapsed = 200_000
    }
  }), {message: /indisponible/})
  t.is(attempts, 1)
})

test('leaving the page during a wait stops any further upload', async t => {
  const controller = new AbortController()
  let attempts = 0
  await t.throwsAsync(() => uploadWithAntivirusRetry(() => {
    attempts++
    return unavailable
  }, {...options(), signal: controller.signal, wait: () => controller.abort()}), {name: 'AbortError'})
  t.is(attempts, 1)
})
