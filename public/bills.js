import { currency } from './stores.js'

export function setupBills({ $, modal, money, esc, tell, icon, member, mixedPayer }) {
  let version = 0,
    historyOpen = false
  const mine = (b) => (member().id === 1 ? b.ownerShare : b.total - b.ownerShare)
  const friend = () => member().names[2 - member().id] || 'Roommate'
  function summary(b) {
    if (b.settled) return 'Settled'
    if (!b.payer) return 'Your share ' + money(mine(b))
    const paid = b.ownerPaid ?? (b.payer === 1 ? b.total : 0)
    const balance = (paid - b.ownerShare) * (member().id === 1 ? 1 : -1)
    if (!balance) return 'Paid'
    return (balance > 0 ? friend() + ' owes you ' : 'You owe ' + friend() + ' ') + money(Math.abs(balance))
  }
  async function refresh() {
    const current = ++version
    try {
      const response = await fetch('/bills')
      if (!response.ok) throw Error()
      const rows = await response.json()
      if (version !== current) return
      const list = $('billList')
      const settled = rows.filter((b) => b.settled).length
      const split = rows.length - settled
      const buttons = rows.map(
        (b, i) => `<button class="line" data-bill="${i}"><span class="copy">${esc(b.name)}
    <small>${esc(summary(b))}${!b.payer && !b.settled && b.due ? ' · Due ' + new Date(b.due + 'T12:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : ''}</small></span><span class="price">${money(b.total)}</span></button>`,
      )
      function render() {
        const html =
          buttons.slice(0, split).join('') +
            (settled
              ? `<button class="section" id="settled" aria-expanded="${historyOpen}">Settled (${settled}) ${icon(historyOpen ? 'up' : 'down', 16)}</button>` +
                (historyOpen ? buttons.slice(split).join('') : '')
              : '') || '<p class="empty">No bills yet</p>'
        if (list.innerHTML !== html) list.innerHTML = html
      }
      render()
      list.onclick = (e) => {
        const button = e.target.closest('button')
        if (button?.id === 'settled') {
          historyOpen = !historyOpen
          render()
        } else if (button) edit(rows[button.dataset.bill])
      }
    } catch {
      if (!$('billList').textContent) $('billList').textContent = 'Connect to see bills'
    }
  }
  $('newBill').onclick = () => edit()
  function edit(b) {
    const me = member().id
    const other = friend()
    const id = b?.id || crypto.randomUUID()
    const half = (total) => (me === 1 ? Math.round(total / 2) : Math.floor(total / 2))
    const equal = !b || mine(b) === half(b.total)
    modal(
      b ? 'Edit bill' : 'New bill',
      `<form id="billForm">
   <input id="billName" required maxlength="60" aria-label="Bill name" placeholder="Rent, electricity…" value="${esc(b?.name || '')}">
   <label class="paid">Total (${currency})<input id="billTotal" type="text" inputmode="decimal" required pattern="[0-9]{1,6}([.,][0-9]{1,2})?" maxlength="9" value="${b ? (b.total / 100).toFixed(2) : ''}"></label>
   <button id="split" type="button" class="paid" aria-expanded="false" aria-controls="shares"><span class="copy"><span id="splitLabel"></span><small id="division"></small></span>${icon('down', 18)}</button>
   <div id="shares" hidden><div class="paid"><label for="part">Your share</label><div class="units"><button type="button" id="percent" aria-pressed="${equal}">%</button><button type="button" id="euros" aria-pressed="${!equal}">${currency}</button></div>
   <input id="part" type="text" inputmode="decimal" required pattern="[0-9]{1,6}([.,][0-9]{1,2})?" maxlength="9" value="${equal ? 50 : (mine(b) / 100).toFixed(2)}"></div>
   </div>
   <label class="paid">Due date<input type="date" id="due" value="${b?.due || ''}"></label>
   <label class="paid"><span class="copy">Paid by</span><select id="payer"><option value="0">Unpaid</option><option value="${me}">You</option><option value="${3 - me}">${esc(other)}</option></select></label>
   <button class="solid">Save</button>
   ${b ? `<button type="button" id="settle" class="other">${b.settled ? 'Reopen' : 'Mark settled'}</button><button type="button" id="deleteBill" class="danger">Delete bill</button>` : ''}
   </form>`,
    )
    const form = $('billForm'),
      part = $('part'),
      payer = $('payer')
    payer.value = b?.payer || 0
    let percent = equal,
      originalCents = null
    const amount = (input) => Number(input.value.replace(',', '.')) || 0
    const total = () => Math.round(amount($('billTotal')) * 100)
    function share() {
      if (originalCents !== null && percent) return originalCents
      const n = amount(part)
      return percent ? (n === 50 ? half(total()) : Math.round((total() * n) / 100)) : Math.round(n * 100)
    }
    function preview() {
      const value = total()
      $('billTotal').setCustomValidity(value ? '' : 'Enter a total')
      part.setCustomValidity(amount(part) > (percent ? 100 : value / 100) ? 'Check your share' : '')
      const even = percent && amount(part) === 50 && share() === half(value)
      $('splitLabel').textContent = even ? 'Split equally' : 'Custom split'
      $('division').textContent = !part.validity.valid
        ? 'Check your share'
        : !value
          ? ''
          : even && value % 2 === 0
            ? money(share()) + ' each'
            : 'You ' + money(share()) + ' · ' + other + ' ' + money(value - share())
      if (!part.validity.valid && $('shares').hidden) expand(true)
    }
    function expand(open) {
      $('shares').hidden = !open
      $('split').setAttribute('aria-expanded', String(open))
    }
    $('split').onclick = () => {
      expand($('shares').hidden || !part.validity.valid)
      if (!$('shares').hidden) part.select()
    }
    part.onfocus = () => part.select()
    function switchUnit(next) {
      if (next === percent || !part.reportValidity()) return
      const cents = share()
      originalCents = next && total() ? cents : null
      percent = next
      part.value = percent ? (total() ? ((cents * 100) / total()).toFixed(2) : 50) : (cents / 100).toFixed(2)
      $('percent').setAttribute('aria-pressed', String(percent))
      $('euros').setAttribute('aria-pressed', String(!percent))
      preview()
      part.select()
    }
    $('percent').onclick = () => switchUnit(true)
    $('euros').onclick = () => switchUnit(false)
    form.oninput = (e) => {
      payer.setCustomValidity('')
      if (e.target === part || e.target === $('billTotal')) originalCents = null
      preview()
    }
    preview()
    if (b?.ownerPaid != null) mixedPayer(b.ownerPaid, payer, $('billTotal'))
    async function save(remove = false, settled = b?.settled || 0) {
      if (form.inert || (!remove && !form.reportValidity())) return
      if (!remove && settled && !Number(payer.value)) {
        payer.setCustomValidity('Choose who paid')
        payer.reportValidity()
        return
      }
      const name = $('billName').value.trim()
      if (!remove && !name) {
        $('billName').focus()
        return
      }
      const data = {
        id,
        updated: b?.updated || 0,
        remove,
        name,
        total: total(),
        ownerShare: me === 1 ? share() : total() - share(),
        due: $('due').value,
        payer: Number(payer.value),
        priorPaid: b?.ownerPaid,
        settled,
      }
      form.inert = true
      try {
        const response = await fetch('/bills', { method: 'POST', body: JSON.stringify(data) })
        if (!response.ok && response.status !== 409) throw Error()
        if (form.isConnected) $('sheet').close()
        if (response.status === 409) tell('Bill changed. Open it again.')
        refresh()
      } catch {
        form.inert = false
        form.querySelector('.solid').textContent = 'Try again'
      }
    }
    form.onsubmit = (e) => {
      e.preventDefault()
      save()
    }
    if (b) {
      $('settle').onclick = () => {
        if (!form.reportValidity()) return
        if (!b.settled && !Number(payer.value)) {
          payer.setCustomValidity('Choose who paid')
          payer.reportValidity()
          return
        }
        const previous = [...$('sheet').childNodes]
        $('sheet').close()
        modal(b.settled ? 'Reopen bill?' : 'Mark settled?', `
          <p>${esc($('billName').value)} · ${money(total())}</p>
          <p>${b.settled ? 'Restore the outstanding balance.' : 'Confirm you’ve settled up.'}</p>
          <button id="confirmBill" class="solid">${b.settled ? 'Reopen' : 'Mark settled'}</button>
          <button id="backBill" class="other">Cancel</button>`)
        $('backBill').onclick = () => $('sheet').replaceChildren(...previous)
        $('confirmBill').onclick = () => {
          $('sheet').replaceChildren(...previous)
          save(false, 1 - b.settled)
        }
      }
      $('deleteBill').onclick = (e) => {
        e.target.textContent = 'Confirm delete'
        e.target.onclick = () => save(true)
      }
    }
  }
  return refresh
}
