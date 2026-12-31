import { currency, timeZone } from './stores.js'

export function setupReceipts({ $, modal, money, esc, tell, icon, checkout, tripStore, member, onDeleted }) {
  const name = (id) => (id === member().id ? 'You' : esc(member().names[id - 1] || 'Roommate'))
  const date = (time) => new Date(time).toLocaleDateString('en-GB', { timeZone })
  const count = (n) => n + (n === 1 ? ' receipt' : ' receipts')
  function payment(r) {
    if (r.ownerPaid != null) {
      const mine = member().id === 1 ? r.ownerPaid : r.total - r.ownerPaid
      return `You paid ${money(mine)} · ${name(3 - member().id)} ${money(r.total - mine)}`
    }
    if (!r.payer) return r.settlement ? 'Payer unknown' : 'Choose payer'
    return 'Paid by ' + (r.payer === member().id ? 'you' : name(r.payer))
  }
  const title = (r) =>
    `<span class="copy">${esc(tripStore(r))}<small>${date(r.purchased)} · ${payment(r)}</small></span>${money(r.total)}`
  const totals = (rows) => ({
    total: rows.reduce((sum, r) => sum + r.total, 0),
    ownerPaid: rows.reduce((sum, r) => sum + (r.ownerPaid ?? (r.payer === 1 ? r.total : 0)), 0),
    ownerShare: rows[0]?.ownerShare,
  })

  function open(heading, body) {
    $('sheet').close()
    modal(heading, body)
  }

  const requests = { list: 0, archive: 0 }
  async function load(query, render) {
    const source = $('sheet').open && $('sheet').firstChild
    const scope = query ? 'archive' : 'list'
    const current = ++requests[scope]
    try {
      const res = await fetch('/receipts' + query)
      if (!res.ok) throw Error()
      const rows = await res.json()
      if (
        current === requests[scope] &&
        !$('receiptList').hidden && !$('expenses').hidden &&
        (source ? $('sheet').open && source === $('sheet').firstChild : !$('sheet').open)
      )
        render(rows)
    } catch {
      if (!$('receiptList').textContent) $('receiptList').textContent = 'Connect to see receipts'
      else if (query) tell('Couldn’t open archive')
    }
  }

  $('newTrip').onclick = () => checkout({ manual: true })
  function history() {
    return load('', (all) => {
      const list = $('receiptList')
      const rows = all.filter((r) => !r.settlement)
      const groups = new Map()
      for (const r of all) {
        if (!r.settlement) continue
        if (!groups.has(r.settlement)) groups.set(r.settlement, [])
        groups.get(r.settlement).push(r)
      }
      const splits = [...groups.values()]
      const html = `<div class="section"><span>${all.length ? count(all.length) + ' · ' + money(totals(all).total) : 'No open receipts'}</span>
        <button id="archive">Archive ${icon('forward', 16)}</button></div>
        ${rows.length ? '<button id="reviewTrips" class="solid">Split or settle</button>' : ''}
        ${rows.map((r, i) => `<button class="line" data-receipt="${i}">${title(r)}</button>`).join('')}
        ${splits.length ? '<div class="section">Saved splits</div>' : ''}
        ${splits.map((group, i) => {
          const summary = totals(group)
          const label = group.length === 1 ? esc(tripStore(group[0])) : count(group.length) + ' · ' + date(group[0].purchased)
          return `<button class="line" data-split="${i}"><span class="copy">${label}<small>${balanceText(summary, false)}</small></span>${money(summary.total)} ${icon('forward', 16)}</button>`
        }).join('')}`
      if (list.innerHTML !== html) list.innerHTML = html
      list.onclick = (event) => {
        const button = event.target.closest('button')
        if (!button) return
        if (button.id === 'archive') archive()
        else if (button.id === 'reviewTrips') selectTrips(rows)
        else if (button.hasAttribute('data-split')) savedSplit(splits[button.dataset.split])
        else {
          const receipt = rows[button.dataset.receipt]
          checkout({ receipt, onDelete: () => confirmAction('delete', [receipt]) })
        }
      }
    })
  }

  function balanceText({ ownerPaid, ownerShare }, settled) {
    const balance = (ownerPaid - ownerShare) * (member().id === 1 ? 1 : -1)
    const other = name(3 - member().id)
    const from = balance > 0 ? other : 'You'
    const to = balance > 0 ? 'you' : other
    const action = settled ? 'paid' : balance > 0 ? 'owes' : 'owe'
    return balance ? `${from} ${action} ${to} ${money(Math.abs(balance))}` : 'Even'
  }

  function breakdown(group, settled) {
    const { total, ownerPaid, ownerShare } = group
    return `<table class="breakdown"><thead><tr><th></th><th>Paid</th><th>Share</th></tr></thead>
      <tbody><tr><th>${name(1)}</th><td>${money(ownerPaid)}</td><td>${money(ownerShare)}</td></tr>
      <tr><th>${name(2)}</th><td>${money(total - ownerPaid)}</td><td>${money(total - ownerShare)}</td></tr></tbody></table>
      <div class="balance">${balanceText(group, settled)}</div>`
  }

  function details(rows) {
    return rows.map((r) => {
      const line = `<span class="line">${title(r)}</span>`
      return r.products.length
        ? `<details><summary>${line}</summary>${r.products.map((p) => `<p class="receipt">${p.quantity} × ${esc(p.product.name)}</p>`).join('')}</details>`
        : line
    }).join('')
  }

  function savedSplit(rows) {
    open(
      'Saved split',
      `<div id="net">${breakdown(totals(rows), false)}</div>${details(rows)}
       <button id="finish" class="solid">Mark settled</button>
       <button id="undoSplit" class="other">Undo split</button>`,
    )
    $('finish').onclick = () => confirmAction('finish', rows)
    $('undoSplit').onclick = () => confirmAction('reopen', rows)
  }

  function selectTrips(rows, picked = rows) {
    open(
      'Select receipts',
      `<div class="section"><button id="toggleAll">Clear all</button><strong id="tripSum"></strong></div>
      ${rows.map((r, i) => `<label class="line tripChoice"><input type="checkbox" ${picked.includes(r) ? 'checked' : ''} value="${i}">${title(r)}</label>`).join('')}
      <button id="splitTrips" class="solid">Review split</button>
      <button id="archiveOnly" class="other">Archive without a split</button>`,
    )
    const inputs = [...$('sheet').querySelectorAll('.tripChoice input')]
    let selected
    function update() {
      selected = inputs.filter((b) => b.checked).map((b) => rows[b.value])
      $('toggleAll').textContent = selected.length === rows.length ? 'Clear all' : 'Select all'
      $('tripSum').textContent = money(selected.reduce((sum, r) => sum + r.total, 0))
      $('archiveOnly').disabled = $('splitTrips').disabled = !selected.length
      $('splitTrips').textContent = selected.some((r) => !r.payer) ? 'Choose missing payer' : 'Review split'
    }
    inputs.forEach((b) => (b.onchange = update))
    $('toggleAll').onclick = () => {
      inputs.forEach((b) => (b.checked = selected.length !== rows.length))
      update()
    }
    $('splitTrips').onclick = () => {
      const missing = selected.find((r) => !r.payer)
      if (!missing) return review(selected)
      $('sheet').close()
      checkout({
        receipt: missing,
        onSaved: ({ payer, total, label = missing.label }) => {
          Object.assign(missing, { payer, total, label, revision: missing.revision + 1 })
          selectTrips(rows, selected)
        },
      })
    }
    $('archiveOnly').onclick = () => confirmAction('archive', selected)
    update()
  }

  // Replace the current sheet. Cancel restores the same selection and split.
  function confirmAction(action, rows, ownerShare) {
    const sheet = $('sheet')
    const previous = [...sheet.childNodes]
    const [label, note, message] = {
      delete: ['Delete', 'This permanently removes the receipt for both of you.', 'Receipt deleted'],
      settle: ['Settle and archive', 'Only confirm after settling up.', 'Receipts archived'],
      split: ['Save split', 'Keep these receipts open until you settle up.', 'Split saved'],
      finish: ['Mark settled', 'Only confirm after settling up.', 'Receipts archived'],
      archive: ['Archive', 'Count as settled without calculating a split.', 'Receipts archived'],
      reopen: rows[0].settled === 0
        ? ['Undo split', 'Keep the receipts and remove the split.', 'Split removed']
        : ['Reopen', 'Remove this settlement and return the selected receipts to open receipts.', 'Receipts reopened'],
    }[action]
    const net = ['settle', 'split', 'finish'].includes(action) ? $('net').querySelector('.balance').outerHTML : ''
    open(
      ['settle', 'archive'].includes(action) ? `${label} ${count(rows.length)}?` : label + '?',
      `<p>${note}</p>${net}
      <div class="confirmRows">${rows.map((r) => `<div class="line">${title(r)}</div>`).join('')}</div>
      <button id="confirmTrips" class="${action === 'delete' ? 'danger' : 'solid'}">${label}</button><button id="cancelTrips" class="other">Cancel</button>`,
    )
    $('cancelTrips').onclick = () => sheet.replaceChildren(...previous)
    $('confirmTrips').onclick = async (e) => {
      const button = e.currentTarget
      button.disabled = $('cancelTrips').disabled = true
      const data =
        action === 'reopen' || action === 'finish'
          ? { action, id: rows[0].settlement, settled: rows[0].settled }
          : action === 'delete'
            ? { action, id: rows[0].id, revision: rows[0].revision }
            : { action, trips: rows.map((r) => [r.id, r.revision]), ownerShare }
      try {
        const response = await fetch('/receipts', { method: 'POST', body: JSON.stringify(data) })
        if (!response.ok && response.status !== 409) throw Error()
        if (response.ok && action === 'delete') onDeleted()
        if (!button.isConnected || !sheet.open) return
        sheet.close()
        history()
        tell(response.status === 409 ? 'Receipts changed. Review them again.' : message)
      } catch {
        if (!button.isConnected) return
        button.disabled = $('cancelTrips').disabled = false
        button.textContent = 'Try again'
      }
    }
  }

  function review(rows) {
    const { total, ownerPaid } = totals(rows)
    const me = member().id
    open(
      'Review split',
      `<div class="section">${count(rows.length)}<strong>${money(total)}</strong></div>
      <div class="paid" id="tripSplit">
      <select aria-label="Whose share" id="whose"><option value="${me}">Your share</option><option value="${3 - me}">${name(3 - me)}’s share</option></select>
      <div class="units"><button id="tripPercent" aria-pressed="true">%</button><button id="tripEuro" aria-pressed="false">${currency}</button></div>
      <input id="tripPart" aria-label="Share" type="text" inputmode="decimal" value="50" maxlength="12"></div>
      <div id="net" role="status"></div>
      <button id="settleTrips" class="solid">Mark settled &amp; archive</button>
      <button id="saveSplit" class="other">Save split</button>
      <button class="other" id="backTrips">Back to receipts</button>`,
    )
    const part = $('tripPart'),
      button = $('settleTrips')
    let percent = true
    let ownerShare = Math.round(total / 2)
    function preview() {
      $('saveSplit').disabled = button.disabled = ownerShare == null
      $('net').innerHTML = button.disabled
        ? '<p class="balance">Check the share</p>'
        : breakdown({ total, ownerPaid, ownerShare }, false)
    }
    function display(asPercent) {
      percent = asPercent
      $('tripPercent').setAttribute('aria-pressed', String(percent))
      $('tripEuro').setAttribute('aria-pressed', String(!percent))
      if (ownerShare == null) {
        part.select()
        return part.oninput()
      }
      const cents = $('whose').value === '1' ? ownerShare : total - ownerShare
      part.value = percent
        ? ownerShare === Math.round(total / 2)
          ? '50'
          : String(Number(((100 * cents) / total).toFixed(2)))
        : (cents / 100).toFixed(2)
      part.select()
      preview()
    }
    part.onfocus = () => part.select()
    part.oninput = () => {
      const value = Number(part.value.replace(',', '.'))
      const units = Math.round(value * 100)
      if (!/^\d+([.,]\d{0,2})?$/.test(part.value) || units > (percent ? 10000 : total)) ownerShare = null
      else {
        const ownerUnits = $('whose').value === '1' ? units : (percent ? 10000 : total) - units
        ownerShare = percent ? Math.round((total * ownerUnits) / 10000) : ownerUnits
      }
      preview()
    }
    $('whose').onchange = () => display(percent)
    $('tripPercent').onclick = () => display(true)
    $('tripEuro').onclick = () => display(false)
    $('backTrips').onclick = () => $('sheet').close()
    button.onclick = () => confirmAction('settle', rows, ownerShare)
    $('saveSplit').onclick = () => confirmAction('split', rows, ownerShare)
    preview()
  }

  function archive() {
    load('?archive', (groups) => {
      open(
        'Archive',
        `<button class="location" id="backTrips">Back to receipts</button>${groups.map((g, i) => `<button class="line" data-group="${i}"><span class="copy">${date(g.settled)}<small>${count(g.trips)}</small></span>${money(g.total)} ${icon('forward', 16)}</button>`).join('') || '<p class="empty">No archived receipts</p>'}`,
      )
      $('backTrips').onclick = () => $('sheet').close()
      $('sheet')
        .querySelectorAll('[data-group]')
        .forEach((btn) => {
          btn.onclick = () => {
            const g = groups[btn.dataset.group]
            load('?settlement=' + g.id, (rows) => {
              if (!rows.length) return archive()
              open(
                'Settled · ' + date(g.settled),
                (g.ownerShare == null ? '<p>Archived without a split</p>' : breakdown(g, true)) +
                  details(rows) +
                  '<button id="reopen" class="other">Reopen receipts</button><button id="backArchive" class="other">Back to archive</button>',
              )
              $('backArchive').onclick = archive
              $('reopen').onclick = () => confirmAction('reopen', rows)
            })
          }
        })
    })
  }
  return history
}
