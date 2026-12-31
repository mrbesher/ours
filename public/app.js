import { stores, currency } from './stores.js'
import { showNearby } from './nearby.js'
import { connect, lock, invite, logout, register, setPassword, pairing, linkDevice } from './account.js'
import { makeSearch, similar, unitPrice, pack, productKey } from './search.js'

import { setupBills } from './bills.js'
import { setupReceipts } from './receipts.js'
const $ = (id) => document.getElementById(id)
const paths = {
  barcode: 'M3 8V5h4m10 0h4v3M3 16v3h4m10 0h4v-3M7 9v6m3-6v6m4-6v6m3-6v6',
  external: 'M6 18 18 6M7 6h11v11',
  house: 'M3 11l9-8 9 8v10h-6v-7H9v7H3z',
  food: 'M3 3v6a4 4 0 0 0 8 0V3M7 3v18M20 3c-4 2-5 5-5 11h5m0-11v18',
  market:
    'M4 13v8h16v-8M2 9l2-6h16l2 6a3.3 3.3 0 0 1-6.7 0 3.3 3.3 0 0 1-6.6 0A3.3 3.3 0 0 1 2 9M9 21v-6h6v6',
  gym: 'M2 10v4m3-8v12m14-12v12m3-8v4M5 12h14',
  park: 'M12 2l7 9h-3l5 6H3l5-6H5zM12 17v5',
  ball: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M2 12h20M12 2v20M5 5q9 7 0 14M19 5q-9 7 0 14',
  run: 'M17 4a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0M5 10l3-4 5 2 3 4h5M13 8l-3 6 6 2 1 5M10 14l-3 5H2',
  book: 'M12 6Q8 3 2 4v15q6-1 10 2 4-3 10-2V4q-6-1-10 2v15',
  skate: 'M2 9q1 4 5 4h10q4 0 5-4M7 18h.1M17 18h.1',
  swim: 'M3 15q2-3 5 0t5 0 5 0t4 0M3 20q2-3 5 0t5 0 5 0t4 0M6 13l6-5-5-3 4-2M21 8a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  pin: 'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  down: 'm6 9 6 6 6-6',
  up: 'm6 15 6-6 6 6',
  forward: 'm9 6 6 6-6 6',
  plus: 'M5 12h14M12 5v14',
  minus: 'M5 12h14',
  check: 'm5 12 5 5L20 6',
  share: 'M12 15V3m-5 5 5-5 5 5M5 11H4v10h16V11h-1',
  search: 'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0ZM16 16l5 5',
  close: 'm6 6 12 12M6 18 18 6',
  edit: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 11v5m0-9v.3',
  bill: 'M5 21V3l3 2 4-2 4 2 3-2v18l-3-2-4 2-4-2-3 2M9 10h6m-6 4h4',
  bag: 'M4 8h16l-2 13H6ZM9 8V6a3 3 0 0 1 6 0v2',
}
const icon = (name, size = 21) =>
  `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`
const esc = (value) =>
  String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const money = (cents) => currency + (cents / 100).toFixed(2)
const shortName = (id) => stores[id]?.[0] || ''
const uncertain =
  '<span class="uncertain" role="img" aria-label="Check in store" title="Check in store">?</span>'
let places
const ready = Object.keys(stores)
let distances = {},
  requested,
  fallback,
  nearbyTimer
const tabs = { shopping: 'bag', expenses: 'bill', places: 'pin' }
const nav = document.querySelector('nav')
const billPage = setupBills({ $, modal, money, esc, tell, icon, member: () => me, mixedPayer })
nav.innerHTML = Object.entries(tabs)
  .map(
    ([id, path]) =>
      `<button data-tab="${id}" aria-pressed="${id === 'shopping'}">${icon(path)}${id[0].toUpperCase() + id.slice(1)}</button>`,
  )
  .join('')
function currentTab() {
  const tab = new URLSearchParams(location.search).get('tab')
  return tab === 'receipts' || Object.hasOwn(tabs, tab) ? tab : 'shopping'
}
nav.onclick = (e) => navigate(e.target.closest('button')?.dataset.tab)
$('expenseTabs').onclick = (e) => navigate(e.target.closest('button')?.dataset.view)
function navigate(id) {
  if (!id) return
  if (id !== currentTab()) history.pushState(null, '', id === 'shopping' ? '/' : '/?tab=' + id)
  showTab(id)
}
window.addEventListener('popstate', () => {
  if (me) showTab(currentTab())
})
function showTab(id) {
  if (sheet.open) sheet.close()
  const receipts = id === 'receipts'
  const section = receipts ? 'expenses' : id
  for (const tab of Object.keys(tabs)) {
    $(tab).hidden = section !== tab
    nav.querySelector('[data-tab=' + tab + ']').setAttribute('aria-pressed', String(section === tab))
  }
  $('brand').hidden = id === 'shopping'
  $('store').hidden = id !== 'shopping'
  if (section === 'expenses') {
    for (const btn of $('expenseTabs').children)
      btn.setAttribute('aria-pressed', String(btn.dataset.view === id))
    $('newBill').hidden = $('billList').hidden = receipts
    $('newTrip').hidden = $('receiptList').hidden = !receipts
    if (receipts) historyPage()
    else billPage()
  }
  if (id === 'shopping') loadFrequent()
  if (id === 'places') {
    if (places) showNearby(places, esc, icon)
    else loadPlaces()
  }
  window.scrollTo(0, 0)
}
async function loadPlaces() {
  try {
    const res = await api('/nearby')
    if (!res.ok) throw Error()
    const data = await res.json()
    distances = data.distances
    if (!$('results').hidden) results()
    places = data
    if (!$('places').hidden) showNearby(places, esc, icon)
  } catch {
    if (!$('placeList').textContent) $('placeList').textContent = 'Connect to see places'
  }
}

const input = $('query'),
  sheet = $('sheet')
let me,
  store = Object.hasOwn(stores, localStorage.shop) ? localStorage.shop : Object.keys(stores)[0]
let rows = JSON.parse(localStorage.items || '[]'),
  pending = JSON.parse(localStorage.edits || '[]')
let picks = [],
  frequent = [],
  catalog = new Map(),
  search = () => [],
  choices = [],
  openBought = false,
  busy = false,
  timer,
  editing
const api = fetch.bind(window)
function tell(text, undo) {
  clearTimeout(timer)
  $('notice').textContent = text
  if (typeof undo === 'function') {
    const button = document.createElement('button')
    button.textContent = 'Undo'
    button.onclick = () => {
      $('notice').hidden = true
      undo()
    }
    $('notice').append(button)
  }
  $('notice').hidden = false
  timer = setTimeout(() => ($('notice').hidden = true), typeof undo === 'function' ? 4000 : 2500)
}
function show(auth) {
  $('gate').hidden = auth
  $('home').hidden = !auth
  $('skeleton').hidden = true
}
function change(edit) {
  let row = rows.find((r) => r.id === edit.id)
  if (edit.quantity === 0) rows = rows.filter((r) => r !== row)
  else if (!row) rows.push({ bought: 0, ...edit })
  else Object.assign(row, edit, edit.product ? { bought: 0 } : {})
  if (edit.bought !== undefined && row) row.product.purchase = edit.purchase
  pending.push(edit)
  localStorage.edits = JSON.stringify(pending)
  localStorage.items = JSON.stringify(rows)
  draw()
  sync()
}
async function sync() {
  if (!me || busy) return
  busy = true
  try {
    do {
      const edit = pending[0]
      const res = await api('/items', edit ? { method: 'POST', body: JSON.stringify(edit) } : {})
      if (res.status === 401) {
        me = null
        localStorage.removeItem('member')
        lock()
        return
      }
      if (res.status === 409) {
        pending.shift()
        localStorage.edits = JSON.stringify(pending)
        tell('Item changed on another phone')
        break
      }
      if (!res.ok) throw Error()
      const current = await res.json()
      if (edit) {
        pending.shift()
        localStorage.edits = JSON.stringify(pending)
      }
      if (!pending.length && JSON.stringify(current) !== JSON.stringify(rows)) {
        rows = current
        localStorage.items = JSON.stringify(rows)
        draw()
      }
    } while (pending.length)
  } catch {
    if (pending.length) tell('Offline · saved on this phone')
  } finally {
    busy = false
    const waiting = $('checkout')?.querySelector('[data-wait]')
    if (waiting && !pending.length) {
      waiting.disabled = false
      delete waiting.dataset.wait
    }
  }
}
async function loadStore(next) {
  requested = next
  clearTimeout(nearbyTimer)
  const res = await api('/catalog/' + next + '?v=21')
  if (!res.ok) throw Error('catalog')
  const products = await res.json()
  if (requested !== next) return
  fallback = new Map()
  search = makeSearch(products)
  picks = products.slice(0, 6)
  catalog = new Map(products.filter((p) => !p.archived).map((p) => [p.id, p]))
  store = localStorage.shop = next
  draw()
}
function start(member, approve) {
  me = member
  $('share').textContent = me.names[me.id - 1][0].toUpperCase()
  show(true)
  const tab = currentTab()
  showTab(tab)
  if (approve) linkDevice(modal, tell)
  if (tab !== 'places') loadPlaces()
  draw()
  sync()
  loadStore(store).catch(() => tell('Catalog unavailable'))
}
$('share').onclick = async () => {
  try {
    me = await (await api('/auth/me')).json()
  } catch {}
  if (!me) {
    lock()
    return
  }
  const canInvite = me.id === 1 && !me.names[1]
  modal(
    me.names[me.id - 1],
    `${me.username ? `<small>Username · ${esc(me.username)}</small>` : '<button class="solid" id="passwordSetup">Set username and password</button>'}${!me.passkey ? '<input id="given" placeholder="Your name" aria-label="Your name" maxlength="32" autocomplete="given-name"><button class="other" id="register">Save passkey</button>' : ''}${canInvite ? '<button class="solid" id="invite">Invite roommate</button>' : ''}<button class="other" id="device">Link a device</button><button class="other" id="logout">Sign out</button>`,
  )
  if ($('passwordSetup'))
    $('passwordSetup').onclick = () => {
      sheet.close()
      setPassword(modal, tell)
    }
  $('device').onclick = () => {
    sheet.close()
    linkDevice(modal, tell)
  }
  if (!me.passkey)
    $('register').onclick = async () => {
      const name = $('given').value.trim() || me.names[me.id - 1]
      try {
        await register(name)
        sheet.close()
        $('share').textContent = name[0].toUpperCase()
        tell('Passkey saved')
      } catch {
        sheet.close()
        tell('Couldn’t save passkey')
      }
    }
  if (canInvite)
    $('invite').onclick = () => {
      sheet.close()
      invite(tell)
    }
  if ($('logout'))
    $('logout').onclick = () => {
      sheet.close()
      if (pending.length) tell('Wait for your edits to sync')
      else if (me.passkey || me.username) logout().catch(() => tell('Connect to sign out'))
      else {
        modal(
          'Sign out?',
          '<p>You’ll need another signed-in device or a new invite to come back.</p><button class="danger" id="confirmLogout">Sign out</button>',
        )
        $('confirmLogout').onclick = () => {
          sheet.close()
          logout().catch(() => tell('Connect to sign out'))
        }
      }
    }
}
function modal(title, body) {
  sheet.innerHTML = `<div class="heading"><h2 id="sheetTitle">${esc(title)}</h2><button aria-label="Close" class="close">${icon('close')}</button></div>${body}`
  sheet.querySelector('.close').onclick = () => sheet.close()
  const zoom = sheet.querySelector('.zoom')
  if (zoom)
    zoom.onclick = () => {
      const large = zoom.getAttribute('aria-expanded') === 'false'
      zoom.setAttribute('aria-expanded', String(large))
      zoom.setAttribute('aria-label', large ? 'Shrink photo' : 'Enlarge photo')
    }
  sheet.showModal()
}
sheet.onclick = (e) => {
  if (e.target === sheet && e.clientY < sheet.getBoundingClientRect().top) sheet.close()
}
$('store').onclick = () => {
  modal(
    'Store',
    (editing
      ? ''
      : `<button id="all" class="line location">${icon('search')}Search all stores${allStores ? icon('check') : ''}</button>`) +
      Object.entries(stores)
        .map(
          ([id, [name, address]]) =>
            `<button data-store="${id}" class="line"><span class="copy">${esc(name)}<small>${esc([address, distances[id]].filter(Boolean).join(' · '))}</small></span>${!allStores && store === id ? icon('check') : ''}</button>`,
        )
        .join(''),
  )
  if ($('all'))
    $('all').onclick = () => {
      sheet.close()
      setScope(true)
      if (!input.value.trim()) input.focus()
    }
  sheet.querySelectorAll('[data-store]').forEach(
    (button) =>
      (button.onclick = () => {
        sheet.close()
        if (editing) finish()
        else if (allStores) setScope(false)
        if (store === button.dataset.store) {
          requested = store
          return
        }
        loadStore(button.dataset.store).catch(() => tell('Couldn’t open store'))
      }),
  )
}
function photo(p, large = false) {
  if (!p.image) return `<span class="pic">${icon('bag')}</span>`
  const src = p.image
  const image = `<img class="pic" alt="" loading="lazy" src="${esc(src)}">`
  return large
    ? `<button class="zoom" aria-label="Enlarge photo" aria-expanded="false">${image}</button>`
    : image
}
function thumbnail(p, action) {
  return `<button class="inspect" ${action} aria-haspopup="dialog" aria-label="Details for ${esc(p.name)}">${photo(p)}${icon('edit', 17)}</button>`
}
function label(p, extra = '') {
  const count = p.title?.endsWith('Eggs') && pack(p).count
  return `<span class="copy">${esc(p.title || p.name)}${count ? ' · ' + count : ''}${p.title ? `<small>${esc(p.name)}</small>` : ''}${extra}</span>`
}
const keyOf = (p) => productKey(p, p.store || store)
function localProduct(p) {
  const found = catalog.get(p.id)
  return found && keyOf(found) === keyOf(p) ? found : undefined
}
function productOf(row) {
  if (row.bought) return row.product.purchase || row.product
  const p = row.product
  if (p.id && p.store === store && missing(row))
    return { ...p, price: null, comparison: null, archived: !p.unverified }
  return localProduct(p) || p
}
function availability(p) {
  if (p.archived) return 'No longer listed'
  if (p.unverified) return 'Check in store'
  if (p.seen)
    return (
      'Seen ' +
      new Date(p.seen).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
    )
  return ''
}
function priceEach(p) {
  const unit = unitPrice(p)
  if (!unit) return ''
  return (unit.value < 1 ? '<' + money(1) : money(Math.round(unit.value))) + '/' + unit.unit
}
const missing = (row) => !row.bought && row.product.id && catalog.size && !localProduct(row.product)
const position = (row) => localProduct(row.product)?.aisle
function closestMatch(product) {
  const candidate = similar(product, catalog.values())[0]
  if (!candidate) return
  const wanted = pack(product),
    found = pack(candidate)
  if (wanted.count && wanted.count !== found.count) return
  if (
    wanted.amount &&
    (wanted.unit !== found.unit || found.amount < wanted.amount / 2 || found.amount > wanted.amount * 2)
  )
    return
  return candidate
}
function listRow(row, match) {
  const p = productOf(row)
  const price = p.price == null ? '' : money(row.quantity * p.price)
  const rate = !row.bought && looseProduce(p) ? `<small>${esc(priceEach(p))}</small>` : ''
  const selected = !row.bought && row.product.compared && row.product.store !== store && !missing(row)
  const detail = row.quantity > 1 ? `<small>× ${row.quantity}</small>` : ''
  const note = row.bought
    ? shortName(p.store || store)
    : missing(row)
      ? [shortName(row.product.store || store), availability(p)].filter(Boolean).join(' · ')
      : availability(p) || (position(row) ? 'Aisle ' + position(row) : selected ? '' : p.department)
  const extra =
    !row.bought && p.unverified ? uncertain : note ? `<small class="location">${esc(note)}</small>` : ''
  return `<div class="row ${row.bought ? 'done' : ''}">
    ${p.image ? thumbnail(p, `data-edit="${esc(row.id)}"`) : ''}
    <button class="line" data-tick="${esc(row.id)}" aria-pressed="${!!row.bought}">
      ${label(p, extra)}<span class="price">${detail}${price}${rate}${selected ? `<small>${esc(shortName(store))}</small>` : ''}</span>
      <span class="tick">${row.bought ? icon('check', 16) : ''}</span></button>
    ${p.image ? '' : `<button class="edit" aria-label="Edit ${esc(p.name)}" data-edit="${esc(row.id)}">${icon('edit')}</button>`}</div>
    ${
      match
        ? `<div class="options">${thumbnail(match, `data-match="${esc(row.id)}"`)}<button class="line" data-match="${esc(row.id)}"><span class="copy"><small>Closest match</small>${esc(match.name)}</span><span class="price">${money(match.price * row.quantity)}</span>${icon('forward', 16)}</button></div>`
        : missing(row)
          ? `<button class="swap" data-swap="${esc(row.id)}">Find similar</button>`
          : ''
    }`
}
function snapshot(p) {
  const { id, name, title, image, price, slug } = p
  return {
    id,
    name,
    title,
    image,
    price,
    slug,
    department: p.department,
    description: p.description?.slice(0, 320),
    english: p.english?.slice(0, 420),
    seen: p.seen,
    compared: p.compared,
    unverified: p.unverified,
    archived: p.archived,
    comparison: p.comparison,
    store: p.store || store,
  }
}
function toggle(row) {
  const bought = !row.bought
  const purchase = bought ? { ...snapshot(productOf(row)), store } : null
  if (missing(row)) {
    purchase.price = null
    purchase.comparison = null
  }
  change({ id: row.id, bought, purchase })
  if (bought)
    tell('Bought', () => {
      const current = rows.find((r) => r.id === row.id)
      if (
        current?.bought &&
        current.quantity === row.quantity &&
        JSON.stringify(current.product.purchase) === JSON.stringify(purchase)
      )
        toggle(current)
    })
  else $('notice').hidden = true
}
function alternatives(row) {
  editing = row
  input.value = row.product.title || row.product.name
  input.focus()
  input.select()
  results()
}
const tripStore = (r) => r.label || stores[r.store]?.[0] || 'Unnamed market'
const historyPage = setupReceipts({
  $, modal, money, esc, tell, icon, checkout, tripStore, member: () => me, onDeleted: loadFrequent,
})

function mixedPayer(ownerPaid, select, input) {
  select.add(new Option('Both', '3', true, true))
  const amounts = document.createElement('small')
  select.previousElementSibling.append(amounts)
  function update() {
    const total = Math.round(Number(input.value.replace(',', '.')) * 100)
    const both = select.value === '3'
    const valid = total > ownerPaid
    amounts.hidden = !both
    const mine = me.id === 1 ? ownerPaid : total - ownerPaid
    amounts.textContent = valid
      ? `You ${money(mine)} · ${me.names[2 - me.id] || 'Roommate'} ${money(total - mine)}`
      : 'Check the total'
    select.setCustomValidity(both && !valid ? 'Check the total or choose one payer' : '')
  }
  select.form.addEventListener('input', update)
  update()
}

function checkout({
  receipt, entered, manual = false, payer = receipt?.payer ?? me.id, onSaved, onDelete,
} = {}) {
  const finishing = !manual && !receipt
  const tripId = manual ? crypto.randomUUID() : null
  const items = manual
    ? []
    : receipt?.products || rows.filter((r) => r.bought && productOf(r).store === store)
  const savedProduct = (r) => (receipt ? r.product : productOf(r))
  if (finishing && !items.length) return
  const estimate =
    items.length && items.every((r) => savedProduct(r).price != null)
      ? items.reduce((sum, r) => sum + savedProduct(r).price * r.quantity, 0)
      : null
  const value = entered ?? receipt?.total ?? estimate
  const awaiting = new Set(pending.map((edit) => edit.id))
  $('notice').hidden = true
  const editableName = manual || receipt?.store === 'other'
  const picker = editableName
    ? `<input id="tripStore" list="suggestedStores" placeholder="Dinner, groceries, bowling…" aria-label="Receipt name" maxlength="60" autocomplete="off" value="${esc(receipt?.label || '')}">
       <datalist id="suggestedStores"><option value="Unnamed market"></option>${Object.values(stores)
         .map(([name]) => `<option value="${esc(name)}"></option>`)
         .join('')}</datalist>`
    : ''
  modal(
    manual ? 'Add receipt' : editableName ? 'Edit receipt' : receipt ? tripStore(receipt) : stores[store][0],
    `<form id="checkout">${picker}${entered != null ? '<p role="status">List changed. Check items.</p>' : ''}<label class="paid">Total (${currency})<input id="total" type="text" pattern="[0-9]{1,5}([.,][0-9]{1,2})?" maxlength="8" required inputmode="decimal" value="${value == null ? '' : (value / 100).toFixed(2)}"></label>
    <label class="paid"><span class="copy">Paid by</span><select id="tripPayer" required>
      ${payer ? '' : '<option value="" disabled selected>Choose</option>'}
      <option value="${me.id}">You</option>
      <option value="${3 - me.id}">${esc(me.names[2 - me.id] || 'Roommate')}</option>
    </select></label>
    <button class="solid">${finishing ? 'Finish trip' : 'Save'}</button></form>
    ${onDelete ? '<button id="deleteReceipt" class="danger">Delete receipt</button>' : ''}
    ${items.map((r) => `<p class="receipt">${r.quantity} × ${esc(savedProduct(r).name)}</p>`).join('')}`,
  )
  if (onDelete) $('deleteReceipt').onclick = onDelete
  if (payer) $('tripPayer').value = payer
  if (receipt?.ownerPaid != null) mixedPayer(receipt.ownerPaid, $('tripPayer'), $('total'))
  if (manual) {
    $('total').oninput = (e) =>
      e.target.setCustomValidity(Number(e.target.value.replace(',', '.')) > 0 ? '' : 'Enter a total')
    $('tripStore').focus()
  }
  $('total').onfocus = (e) => e.target.select()
  if (finishing && pending.length) {
    const button = $('checkout').querySelector('button')
    button.dataset.wait = ''
    button.disabled = true
    sync()
  }
  $('checkout').onsubmit = async (e) => {
    e.preventDefault()
    const button = e.target.querySelector('button')
    if (button.disabled) return
    const total = Math.round(Number($('total').value.replace(',', '.')) * 100)
    if (total > 9999999) return
    const label = $('tripStore')?.value.trim()
    const branch = manual && Object.keys(stores).find((id) => stores[id][0] === label)
    const data = manual
      ? { tripId, total, store: branch || 'other' }
      : receipt
        ? { id: receipt.id, total, revision: receipt.revision, priorPaid: receipt.ownerPaid }
        : {
            store,
            total,
            versions: items.map((r) => {
              const current = awaiting.has(r.id) && rows.find((x) => x.id === r.id)
              const same =
                current &&
                current.bought &&
                current.quantity === r.quantity &&
                JSON.stringify(productOf(current)) === JSON.stringify(savedProduct(r))
              return [r.id, same ? current.updated : r.updated]
            }),
          }
    if (editableName && !branch) data.label = label
    data.payer = Number($('tripPayer').value)
    const remove = $('deleteReceipt')
    if (remove) remove.disabled = true
    button.disabled = true
    try {
      const res = await api('/receipts', { method: 'POST', body: JSON.stringify(data) })
      if (!res.ok && res.status !== 409) throw Error()
      if (e.target.isConnected && sheet.open) {
        sheet.close()
        if (res.ok && onSaved) return onSaved(data)
      }
      if (currentTab() === 'receipts') historyPage()
      if (finishing) {
        loadFrequent()
        await sync()
      }
      if (finishing && res.status === 409 && !sheet.open) checkout({ entered: total, payer: data.payer })
      if (!sheet.open)
        tell(
          res.ok
            ? 'Receipt saved'
            : manual
              ? 'Receipt already saved'
              : receipt
                ? 'Receipt changed. Open it again.'
                : 'List changed. Check the items again.',
        )
    } catch {
      if (remove) remove.disabled = false
      button.disabled = false
      button.textContent = 'Try again'
    }
  }
}

let frequentRequest = 0
async function loadFrequent() {
  const request = ++frequentRequest
  try {
    const response = await api('/receipts?frequent')
    if (!response.ok) return
    const purchases = await response.json()
    if (request !== frequentRequest) return
    const counts = new Map()
    for (const p of purchases) {
      const key = keyOf(p)
      if (!counts.has(key)) counts.set(key, { ...p, trips: 0 })
      counts.get(key).trips++
    }
    // Purchases arrive newest first, so ties favour recently bought products.
    frequent = [...counts.values()].sort((a, b) => b.trips - a.trips)
    if (!input.value && catalog.size) draw()
  } catch {
    // Keep the last suggestions when offline.
  }
}
function quick() {
  const recent = rows
    .filter((r) => r.bought)
    .sort((a, b) => b.updated - a.updated)
    .map(productOf)
  choices = [
    ...new Map(
      [...frequent, ...recent, ...picks]
        .filter(Boolean)
        .map(localProduct)
        .filter(Boolean)
        .map((p) => [p.id, p]),
    ).values(),
  ].slice(0, 6)
  return choices.length
    ? `<div class="section">Quick add</div><div class="quick">${choices.map((p, i) => `<div class="tile">${thumbnail(p, `data-inspect="${i}"`)}<button data-add="${i}" aria-label="Add ${esc(p.name)}"><span class="plus">${icon('plus')}</span><span class="name">${esc({ 'Semi-skimmed milk': 'Milk', 'Toast bread': 'Bread' }[p.title] || p.title || p.name)}</span></button></div>`).join('')}</div>`
    : ''
}
function draw() {
  storeLabel()
  const active = rows.filter((r) => !r.bought),
    bought = rows.filter((r) => r.bought)
  function order(r) {
    const department = productOf(r).department
    if (missing(r) || (!department && !position(r))) return 'zz'
    return position(r) || (department === 'Frozen' ? 'zy' : 'z' + department)
  }
  if (catalog.size)
    active.sort((a, b) => String(order(a)).localeCompare(String(order(b)), 'en', { numeric: true }))
  let listed = 0,
    swaps = 0,
    unpriced = 0,
    unresolved = 0,
    substituted = false,
    mixed = false
  const lines = active.map((row) => {
    const p = productOf(row)
    const absent = missing(row)
    const match = absent ? closestMatch(row.product) : null
    if (p.price == null) unpriced++
    else {
      listed += p.price * row.quantity
      if (absent) mixed = true
    }
    const estimate = match || p
    if (match) substituted = true
    if (estimate.price == null) unresolved++
    else swaps += estimate.price * row.quantity
    return listRow(row, match)
  })
  const total =
    unpriced === active.length
      ? 'Price unknown'
      : unpriced
        ? money(listed) + ' subtotal'
        : (mixed ? 'Listed ' : '≈ ') + money(listed)
  $('sum').innerHTML =
    !active.length || !catalog.size
      ? ''
      : total + (substituted ? `<small>${money(swaps)}${unresolved ? '+' : ''} with swaps</small>` : '')
  const canFinish = bought.some((r) => productOf(r).store === store)
  const boughtSection = bought.length
    ? `<div class="section"><button id="bought" aria-expanded="${openBought}">Bought (${bought.length}) ${icon(openBought ? 'up' : 'down', 16)}</button>${canFinish ? '<button id="trip">Add total</button>' : ''}</div>` +
      (openBought ? bought.map((row) => listRow(row)).join('') : '')
    : ''
  $('list').innerHTML =
    (active.length
      ? lines.join('')
      : `<div class="empty"><img src="/basket.svg" alt=""><h2>${bought.length ? 'All done' : 'Your list is empty'}</h2></div>`) +
    boughtSection +
    (!active.length ? quick() : '')
  if (!$('results').hidden) results()
}
let lastQuery = '',
  limit = 36
let allStores = false,
  comparison,
  offerWorker
function storeLabel() {
  $('store').innerHTML =
    (allStores
      ? icon('search', 18) + 'All stores'
      : icon('pin', 18) +
        '<span>' +
        esc(shortName(store)) +
        '</span>') + icon('down', 16)
}
function setScope(all) {
  allStores = all
  storeLabel()
  limit = 36
  results()
  window.scrollTo(0, 0)
}
function compareResults(query) {
  const count = limit + 1
  if (comparison?.query !== query || comparison.limit !== count) {
    if (!offerWorker) {
      offerWorker = new Worker('/extended.js', { type: 'module' })
      offerWorker.onmessage = ({ data }) => {
        if (comparison?.query !== data.query || comparison.limit !== data.limit) return
        comparison = data
        if (allStores && !$('results').hidden && input.value.trim() === data.query) results()
      }
    }
    const request = { query, limit: count }
    comparison = request
    offerWorker.postMessage(request)
  }
  if (comparison.failed) {
    $('results').innerHTML = '<button class="other" id="retry">Try again</button>'
    return []
  }
  if (!comparison.items) {
    $('store').setAttribute('aria-busy', 'true')
    if (!$('more') || limit === 36) $('results').innerHTML = ''
    else $('more').disabled = true
    return []
  }
  return comparison.items
}
function looseProduce(p) {
  return p.department === 'Produce' && /^2\d{12}$/.test(p.id) && p.comparison?.unit === 'kg' && !pack(p).amount
}
function cost(p) {
  const unit = priceEach(p)
  if (looseProduce(p) && p.price != null)
    return `<span class="price">${esc(unit)}<small>≈ ${money(p.price)} each</small></span>`
  return `<span class="price">${p.price == null ? '' : money(p.price)}${unit ? `<small>${esc(unit)}</small>` : ''}</span>`
}
function offerAt(p, offer) {
  return { ...p, ...offer, comparison: offer.comparison, seen: offer.seen }
}
function productInfo(item, row) {
  const local = localProduct(item)
  if (item.offers && local) item = { ...item, description: local.description, english: local.english }
  const source = item.store || store
  const description = item.description || (source === store && local?.description)
  const { count, amount, unit } = pack(item)
  const summary = [item.department, count ? count + ' pcs' : '', amount ? amount + ' ' + unit : '']
    .filter(Boolean)
    .join(' · ')
  const comparing = item.offers?.length > 1
  const detail = item.english || (comparing ? '' : summary)
  const other =
    row && !row.bought && row.product.compared && row.product.store !== source ? row.product : null
  const aisle = source === store ? local?.aisle : item.aisle
  const place = [shortName(source), availability(item), aisle && 'Aisle ' + aisle].filter(Boolean).join(' · ')
  return `<div class="detail">${photo(item, true)}<span class="copy">${item.title ? esc(item.name) : ''}${comparing ? '' : `<small>${item.unverified ? 'Check in store' : esc(place)}</small>${cost(item)}`}</span></div>
  ${other ? `<small class="location">${esc(shortName(other.store))}${other.price != null ? ' · ' + money(other.price) : ''}${priceEach(other) ? ' · ' + esc(priceEach(other)) : ''}</small>` : ''}
  ${detail ? `<p lang="en" class="description">${esc(detail)}</p>` : ''}
  ${description ? `<details><summary>Description</summary><p class="description">${esc(description)}</p></details>` : ''}`
}
function inspect(p) {
  if (editing) return add(null, p)
  if (p.offers?.length > 1) return showOffers(p)
  modal(p.title || p.name, productInfo(p) + '<button class="solid" id="addProduct">Add to list</button>')
  $('addProduct').onclick = () => {
    sheet.close()
    add(null, p)
  }
}
function showOffers(p) {
  modal(
    p.title || p.name,
    productInfo(p) +
      p.offers
        .map(
          (o, i) =>
            `<button class="line" data-offer="${i}"><span class="copy">${esc(shortName(o.store))}<small>${[distances[o.store], availability(o)].filter(Boolean).join(' · ')}</small></span>${cost(offerAt(p, o))}<span class="add">${icon('plus', 18)}</span></button>`,
        )
        .join(''),
  )
  sheet.querySelectorAll('[data-offer]').forEach(
    (button) =>
      (button.onclick = () => {
        sheet.close()
        add(null, offerAt(p, p.offers[button.dataset.offer]))
      }),
  )
}
function resultRow(p, i, closest) {
  const row = rows.find((r) => !r.bought && keyOf(r.product) === keyOf(p))
  const compare = p.offers?.length > 1
  const chosen = row?.product.compared && p.offers?.find((o) => o.store === row.product.store)
  if (chosen) p = offerAt(p, chosen)
  const context = p.offers
    ? [shortName(p.store), availability(p)].filter(Boolean).join(' · ')
    : p.store
      ? [shortName(p.store), distances[p.store]].filter(Boolean).join(' · ')
      : closest
        ? 'Closest match'
        : availability(p)
  const subtitle = p.unverified
    ? ''
    : context
      ? `<small class="location">${esc(context)}${compare ? ` ${icon('down', 16)}<span class="sr">Compare ${p.offers.length} stores</span>` : ''}</small>`
      : ''
  const plus = editing
    ? icon('forward', 18)
    : `<span class="add">${row ? '×' + row.quantity : icon('plus', 18)}</span>`
  const action = compare ? `data-compare="${i}" aria-haspopup="dialog"` : `data-add="${i}"`
  return `<div class="row">${thumbnail(p, `data-inspect="${i}"`)}<button class="line" ${action}>${label(p, subtitle)}${p.unverified ? uncertain : cost(p)}${compare ? '' : plus}</button>${compare ? `<button class="direct" data-add="${i}" aria-label="Add ${esc(p.name)} from ${esc(shortName(p.store))}">${plus}</button>` : ''}</div>`
}
function results() {
  const q = input.value.trim()
  if (q !== lastQuery) {
    limit = 36
    lastQuery = q
  }
  clearTimeout(nearbyTimer)
  $('store').removeAttribute('aria-busy')
  $('scan').hidden = !!q || !!editing
  $('clear').hidden = !q
  $('cancel').hidden = false
  $('list').hidden = true
  $('results').hidden = false
  if (!q) {
    $('results').innerHTML = allStores ? '' : quick()
    return
  }
  if (allStores && !editing) {
    const matches = compareResults(q)
    if (!comparison.items || comparison.failed) return
    choices = matches.slice(0, limit)
    $('results').innerHTML =
      choices.map((p, i) => resultRow(p, i, false)).join('') +
      (matches.length > limit ? '<button class="other" id="more">Show more</button>' : '') +
      `<button class="free" data-add="custom">${icon('plus')}Add “${esc(q)}”</button>`
    return
  }
  const replacing = editing && q === (editing.product.title || editing.product.name)
  const ranked = replacing ? similar(editing.product, catalog.values()) : []
  const matches = [...new Set([...ranked, ...search(q, limit + 2)])].filter(
    (p) => p.id !== editing?.product.id,
  )
  let more = matches.length > limit
  choices = matches.slice(0, limit)
  if (!choices.some((p) => !p.archived) && !editing && q.length >= 3 && catalog.size) {
    const archived = choices
    choices = []
    const others = ready.filter((id) => store !== id)
    for (const id of others) {
      const lookup = fallback.get(id)
      if (lookup) choices.push(...lookup(q, 6).map((p) => ({ ...p, store: id })))
    }
    const next = others.find((id) => !fallback.has(id))
    const loading = others.some((id) => fallback.get(id) === null)
    if (next && choices.length < 3 && !loading) nearbyTimer = setTimeout(() => loadFallback(next), 300)
    choices = [...new Map(choices.map((p) => [keyOf(p), p])).values()]
    const nearbyIds = new Set(choices.map((p) => p.id))
    choices.push(...archived.filter((p) => !nearbyIds.has(p.id)))
    if (choices.length > limit) {
      more = true
      choices.length = limit
    }
  }
  const free = editing
    ? choices.length
      ? ''
      : '<p class="section">No matches</p>'
    : `<button class="free" data-add="custom">${icon('plus')}Add “${esc(q)}”</button>`
  const top = editing
    ? `<p class="section">Replace ${esc(editing.product.title || editing.product.name)}</p>`
    : ''
  $('results').innerHTML =
    top +
    (!editing && q.length >= 3 && !matches.some((p) => !p.archived)
      ? `<button class="other" id="expandSearch">${icon('search', 18)}Search all stores</button>`
      : '') +
    choices.map((p, i) => resultRow(p, i, ranked[0] === p)).join('') +
    (more ? '<button class="other" id="more">Show more</button>' : '') +
    free
}
async function loadFallback(id) {
  const cache = fallback
  if (cache.has(id) || $('results').hidden || !input.value.trim()) return
  cache.set(id, null)
  try {
    const response = await api('/catalog/' + id + '?v=21')
    if (!response.ok) throw Error()
    const data = await response.json()
    if (cache !== fallback) return
    cache.set(id, makeSearch(data.filter((p) => !p.archived)))
    if (!$('results').hidden) results()
  } catch {
    cache.set(id, false)
    if (cache === fallback && !$('results').hidden) results()
  }
}
function finish() {
  clearTimeout(nearbyTimer)
  lastQuery = ''
  allStores = false
  $('store').removeAttribute('aria-busy')
  editing = null
  input.value = ''
  input.blur()
  $('scan').hidden = false
  $('clear').hidden = $('cancel').hidden = $('results').hidden = true
  $('list').hidden = false
  draw()
}
function add(index, selected) {
  let p = selected || (index === 'custom' ? { name: input.value.trim() } : choices[index])
  if (p?.offers) {
    const local = localProduct(p)
    const saved = rows.find((r) => !r.bought && keyOf(r.product) === keyOf(p))?.product
    const chosen = !selected && saved?.compared && p.offers.find((o) => o.store === saved.store)
    p = {
      ...(chosen ? offerAt(p, chosen) : p),
      description: local?.description,
      english: local?.english,
      compared: true,
    }
  }
  if (!p?.name || (editing && index === 'custom')) return
  const existing = rows.find((r) => (p.id ? keyOf(r.product) === keyOf(p) : r.product.name === p.name))
  if (editing) {
    const row = editing
    finish()
    if (existing && !existing.bought && existing.id !== row.id) {
      tell('Already on the list')
      return
    }
    editRow(row, p)
    return
  }
  if (existing && !existing.bought) {
    const different = p.compared && p.store !== existing.product.store
    change({
      id: existing.id,
      quantity: Math.min(999, existing.quantity + 1),
      ...(different ? { product: snapshot(p), replace: existing.updated } : {}),
    })
  } else change({ id: existing?.id || crypto.randomUUID(), product: snapshot(p), quantity: 1 })
  if (index === 'custom' || !input.value.trim()) finish()
  else if (document.activeElement === input) input.select()
}
function editRow(row, replacement) {
  const item = replacement || productOf(row)
  const paid = item.price == null ? '' : (item.price / 100).toFixed(2)
  let quantity = row.quantity
  modal(
    item.title || item.name,
    `${productInfo(item, replacement ? null : row)}
  <div class="step"><button id="minus" aria-label="Decrease">${icon('minus')}</button><span id="amount">${quantity}</span><button id="plus" aria-label="Increase">${icon('plus')}</button></div>
  ${row.bought ? `<label class="paid">Price each (${currency})<input id="paid" inputmode="decimal" type="number" step="0.01" min="0" max="9999" value="${paid}"></label>` : ''}
  <button class="solid" id="save">${replacement ? 'Replace' + (item.price != null ? ' · ' + money(item.price) + ' each' : '') : 'Save'}</button>
  ${!row.bought ? '<button class="other" id="similar">Find similar</button>' : ''}
  ${replacement ? '' : '<button class="danger" id="remove">Remove</button>'}`,
  )
  $('minus').onclick = () => ($('amount').textContent = quantity = Math.max(1, quantity - 1))
  $('plus').onclick = () => ($('amount').textContent = quantity = Math.min(999, quantity + 1))
  $('save').onclick = () => {
    if (row.bought && !$('paid').reportValidity()) return
    if (row.bought && $('paid').value !== paid) {
      const price = $('paid').value === '' ? null : Math.round($('paid').valueAsNumber * 100)
      change({ id: row.id, bought: true, purchase: { ...item, price, comparison: null } })
    }
    sheet.close()
    if (replacement) change({ id: row.id, product: snapshot(replacement), quantity, replace: row.updated })
    else if (quantity !== row.quantity) change({ id: row.id, quantity })
  }
  if ($('similar'))
    $('similar').onclick = () => {
      sheet.close()
      alternatives(row)
    }
  if (replacement) return
  $('remove').onclick = () => {
    sheet.close()
    change({ id: row.id, quantity: 0 })
  }
}
function scanBarcode() {
  modal(
    'Scan barcode',
    `<div class="viewfinder"><video playsinline muted autoplay></video></div>
    <p id="scanStatus" role="status"></p>
    <form id="barcode">
      <input aria-label="Barcode number" placeholder="Barcode number" inputmode="numeric" autocomplete="off" maxlength="24" required>
      <button aria-label="Look up barcode">${icon('forward')}</button>
    </form>
    <button id="scanAgain" class="solid" hidden>Scan again</button>`,
  )
  const form = $('barcode')
  const number = form.querySelector('input')
  const status = $('scanStatus')
  const frame = sheet.querySelector('.viewfinder')
  const again = $('scanAgain')
  const camera = new AbortController()
  let worker
  const active = () => sheet.open && form.isConnected
  function stop() {
    sheet.removeEventListener('close', stop)
    camera.abort()
    worker?.terminate()
  }
  function close() {
    if (active()) sheet.close()
    stop()
  }
  sheet.addEventListener('close', stop, { once: true })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) close()
  }, { signal: camera.signal })
  window.addEventListener('pagehide', close, { signal: camera.signal })
  again.onclick = () => {
    stop()
    scanBarcode()
  }
  number.oninput = () => {
    if (!camera.signal.aborted) {
      camera.abort()
      frame.hidden = true
      again.hidden = false
    }
    status.textContent = ''
  }
  function match(product, failed) {
    worker?.terminate()
    if (!active()) return
    if (product) {
      close()
      return inspect(product)
    }
    form.hidden = again.hidden = false
    status.textContent = failed ? 'Couldn’t load products' : 'No match found'
  }
  function lookup(code) {
    if (!active() || form.hidden) return
    const digits = code.replace(/\s/g, '')
    const sum = [...digits].reverse().reduce((n, d, i) => n + Number(d) * (i % 2 ? 3 : 1), 0)
    if (!/^(?:\d{8}|\d{12,14})$/.test(digits) || sum % 10) {
      status.textContent = 'Check the barcode number'
      return
    }
    camera.abort()
    number.blur()
    frame.hidden = form.hidden = again.hidden = true
    number.value = digits
    const barcode = digits.padStart(13, '0')
    if (!allStores && catalog.has(barcode)) return match(catalog.get(barcode))
    status.textContent = 'Checking stores…'
    worker = new Worker('/extended.js', { type: 'module' })
    worker.onmessage = ({ data: { product, failed } }) =>
      match(product && offerAt(product, product.offers[0]), failed)
    worker.onerror = () => match(null, true)
    worker.postMessage({ barcode, store })
  }
  form.onsubmit = (e) => {
    e.preventDefault()
    lookup(number.value)
  }
  import('./scanner.js')
    .then(({ scan }) => scan(frame.querySelector('video'), camera.signal, lookup))
    .catch(() => {
      if (!active() || camera.signal.aborted) return
      camera.abort()
      frame.hidden = true
      status.textContent = 'Camera unavailable. Enter the number.'
    })
}
$('scan').innerHTML = icon('barcode', 24)
$('scan').onclick = scanBarcode
$('glass').innerHTML = icon('search')
$('clear').innerHTML = icon('close', 18)
input.onfocus = input.oninput = results
$('cancel').onclick = finish
$('clear').onclick = () => {
  input.value = ''
  input.focus()
  results()
}
$('search').onsubmit = (e) => {
  e.preventDefault()
  results()
  input.blur()
}
input.onkeydown = (e) => {
  if (e.key === 'Escape') finish()
}
$('home').onmousedown = (e) => {
  if (e.target.closest('[data-add]')) e.preventDefault()
}
$('home').addEventListener('click', (e) => {
  const button = e.target.closest('button')
  if (!button) return
  const { tick, edit, swap, match, add: index } = button.dataset
  const row = rows.find((r) => r.id === (tick || edit || swap || match))
  if (button.dataset.inspect != null) inspect(choices[button.dataset.inspect])
  if (tick && row) toggle(row)
  if (match && row) {
    const p = closestMatch(row.product)
    if (p) {
      editing = row
      choices = [p]
      add(0)
    }
  }
  if (swap && row) alternatives(row)
  if (edit && row) editRow(row)
  if (index != null) add(index)
  if (button.dataset.compare != null) showOffers(choices[button.dataset.compare])
  if (button.id === 'expandSearch') setScope(true)
  if (button.id === 'retry') {
    comparison = null
    results()
  }
  if (button.id === 'more') {
    limit += 36
    results()
  }
  if (button.id === 'trip') checkout()
  if (button.id === 'bought') {
    openBought = !openBought
    draw()
  }
})
setInterval(() => {
  if (!document.hidden) {
    sync()
    if (me && currentTab() === 'expenses') billPage()
    if (me && currentTab() === 'receipts' && !sheet.open) historyPage()
  }
}, 5000)
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    sync()
    if (me && currentTab() === 'shopping') loadFrequent()
    if (me && currentTab() === 'expenses') billPage()
    if (me && currentTab() === 'receipts' && !sheet.open) historyPage()
  }
})
window.addEventListener('online', sync)
pairing(modal, tell)
connect(start, tell)
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js')
