import { startRegistration, startAuthentication } from './passkeys.js'

const code = location.hash.slice(1)
let pairingCode = code.match(/^pair-(\d{8})$/)?.[1] || ''
if (code) history.replaceState(null, '', '/')
const $ = (id) => document.getElementById(id)
const join = $('join')
async function request(path, data) {
  const res = await fetch(
    '/auth/' + path,
    data
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }
      : {},
  )
  if (!res.ok) throw Error(res.status)
  return res.json()
}
export function lock() {
  $('skeleton').hidden = $('home').hidden = true
  $('gate').hidden = false
  $('sheet').close()
}
// Normalize the username identically on each device. Never persist the password or proof.
async function credentials(form) {
  const username = form.elements.username.value.trim().toLowerCase()
  const encoder = new TextEncoder()
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(form.elements.password.value),
    'PBKDF2',
    false,
    ['deriveBits'],
  )
  const salt = encoder.encode('ours-v1:' + username)
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', iterations: 600000, salt },
    key,
    256,
  )
  return { username, proof: btoa(String.fromCharCode(...new Uint8Array(bits))) }
}

export function setPassword(modal, tell) {
  modal(
    'Set up sign-in',
    `<form id="setup">
 <input name="username" autocomplete="username" aria-label="Username" autocapitalize="none" spellcheck="false" maxlength="32" minlength="3" placeholder="Username" required>
 <input name="password" type="password" autocomplete="new-password" minlength="12" maxlength="256" placeholder="Password · 12+ characters" aria-label="New password" required>
 <input name="repeat" type="password" autocomplete="new-password" maxlength="256" placeholder="Repeat password" aria-label="Repeat password" required>
 <small id="problem" role="status"></small><button class="solid">Save</button></form>`,
  )
  $('setup').onsubmit = async (e) => {
    e.preventDefault()
    const form = e.target
    const problem = $('problem')
    if (!/^[a-z0-9._-]{3,32}$/i.test(form.elements.username.value.trim())) {
      problem.textContent = 'Use letters a–z, numbers, dots, hyphens or underscores.'
      return
    }
    if (form.elements.password.value !== form.elements.repeat.value) {
      problem.textContent = 'Passwords don’t match'
      return
    }
    const button = form.querySelector('button')
    button.disabled = true
    try {
      await request('setup', await credentials(form))
      if (form.isConnected) $('sheet').close()
      tell('Sign-in saved')
    } catch (error) {
      problem.textContent = error.message === '409' ? 'Username already in use' : 'Couldn’t save. Try again.'
      button.disabled = false
    }
  }
}

export async function connect(onLogin, tell) {
  join.onsubmit = async (e) => {
    e.preventDefault()
    const button = join.querySelector('[type=submit]')
    button.disabled = true
    try {
      await request('login', await credentials(join))
      location.reload()
    } catch (error) {
      tell(error.message === '429' ? 'Try again in a minute' : 'Check your username and password')
      button.disabled = false
    }
  }
  $('passkey').onclick = async () => {
    const button = $('passkey')
    button.disabled = true
    try {
      const optionsJSON = await request('options', {})
      await request('verify', await startAuthentication({ optionsJSON }))
      location.reload()
    } catch {
      tell('Couldn’t sign in. Try again.')
    } finally {
      button.disabled = false
    }
  }
  if (code && !code.startsWith('pair-')) {
    try {
      await request('join', { code })
      localStorage.clear()
      location.replace('/')
      return
    } catch {
      tell('Invite expired or already used')
    }
  }
  try {
    const me = await request('me')
    localStorage.member = JSON.stringify(me)
    onLogin(me, !!pairingCode)
  } catch (error) {
    if (!navigator.onLine && localStorage.member) onLogin(JSON.parse(localStorage.member))
    else {
      lock()
      if (pairingCode)
        $('join').insertAdjacentHTML(
          'beforebegin',
          '<p>On your signed-in device, tap your initial, then Link a device and enter ' +
            pairingCode +
            '.</p>',
        )
    }
  }
}
export async function invite(tell, device = false) {
  try {
    const url = location.origin + '/#' + (await request(device ? 'device' : 'invite', {}))
    if (navigator.share) await navigator.share({ title: device ? 'Sign in to Ours' : 'Join Ours', url })
    else {
      await navigator.clipboard.writeText(url)
      tell(device ? 'Link copied · valid for 5 minutes' : 'Invite copied · valid for 24 hours')
    }
  } catch (error) {
    if (error.name !== 'AbortError') tell('Couldn’t create invite')
  }
}
export async function logout() {
  await request('logout', {})
  localStorage.clear()
  location.replace('/')
}
export async function register(name) {
  const optionsJSON = await request('options', { register: true, name })
  await request('verify', await startRegistration({ optionsJSON }))
}

export function linkDevice(modal, tell) {
  const digits = pairingCode
  pairingCode = ''
  modal(
    'Link a device',
    `<form id="approve">
    <p>Only approve a code shown on your own device.</p>
    <input id="pairCode" aria-label="Device code" inputmode="numeric" pattern="[0-9]{8}" required maxlength="8" placeholder="8-digit code" value="${digits}">
    <button class="solid">Approve sign-in</button></form>
    <button class="other" id="deviceLink">Sign in as you · 5 min link</button>`,
  )
  $('approve').onsubmit = async (e) => {
    e.preventDefault()
    const form = e.target
    try {
      await request('approve', { code: $('pairCode').value })
      if (form.isConnected) $('sheet').close()
      tell('Device approved')
    } catch {
      form.querySelector('p').textContent = 'Check the code or get a new one.'
    }
  }
  $('deviceLink').onclick = () => {
    $('sheet').close()
    invite(tell, true)
  }
}

export function pairing(modal, tell) {
  $('pair').onclick = async () => {
    const sheet = $('sheet')
    modal(
      'Sign in',
      '<div id="pairView"><canvas id="qr" width="188" height="188"></canvas><h2 id="digits"></h2><p>Scan with your signed-in phone or enter the code under your initial → Link a device.</p></div>',
    )
    const view = $('pairView')
    try {
      const [{ default: qr }, digits] = await Promise.all([import('./qr.js'), request('pair', {})])
      if (!view.isConnected || !sheet.open) return
      $('digits').textContent = digits.slice(0, 4) + ' ' + digits.slice(4)
      await qr.toCanvas($('qr'), location.origin + '/#pair-' + digits, { width: 188, margin: 2 })
      while (view.isConnected && sheet.open) {
        await new Promise((resolve) => setTimeout(resolve, 2000))
        if (!sheet.open || !view.isConnected) return
        if (document.hidden) continue
        if (await request('claim', {})) {
          localStorage.clear()
          location.reload()
          return
        }
      }
    } catch {
      if (view.isConnected && sheet.open) {
        sheet.close()
        tell('Try a new code')
      }
    }
  }
}
