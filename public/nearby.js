let map
const tags = {
  food: 'restaurant food',
  market: 'market',
  bag: 'groceries supermarket',
}
const normalize = (text) => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/['’]/g, '')

export async function showNearby({ places: groups, destinations = [], home }, esc, icon) {
  if (map) {
    map.invalidateSize()
    return
  }
  const filters = document.getElementById('filters')
  const list = document.getElementById('placeList')
  const query = document.getElementById('placeQuery')
  const clear = document.getElementById('clearPlace')
  document.getElementById('placeGlass').innerHTML = icon('search')
  clear.innerHTML = icon('close', 18)
  await import('/leaflet.js')
  if (map) return
  const L = window.L
  map = L.map('map', { zoomControl: true, attributionControl: false, zoomSnap: 0.25, scrollWheelZoom: false })
  L.control.attribution({ prefix: false }).addTo(map)
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    referrerPolicy: 'origin',
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(map)
  map.fitWorld()
  const layer = L.layerGroup().addTo(map)
  const shortcuts = Object.keys(groups)
  const all = Object.entries({ ...groups, other: destinations })
    .flatMap(([group, entries]) =>
      entries.map(([point, name, address, distance, detail, aliases, type]) => ({
        point,
        name,
        address,
        distance,
        detail,
        type,
        group,
        meters: home ? L.latLng(home).distanceTo(point) : 0,
        text: normalize([name, address, detail, aliases, tags[type]].join(' ')),
      })),
    )
    .sort((a, b) => a.meters - b.meters)
  let rows, homePin
  function directions({ point, name, address, distance, detail, type }) {
    const destination = encodeURIComponent(tags[type] ? name + ', ' + address : point.join(','))
    return `<a class="line" href="https://www.google.com/maps/search/?api=1&query=${destination}" target="_blank" rel="noopener noreferrer"><span class="symbol">${icon(type, 20)}</span><span class="copy">${esc(name)}<small>${esc(address)}</small>${detail ? `<small>${esc(detail)}</small>` : ''}</span><span class="price">${esc(distance)} ${icon('external', 16)}</span></a>`
  }
  function drawPins() {
    layer.clearLayers()
    const clusters = []
    const origin = home && map.latLngToLayerPoint(home)
    for (const place of rows) {
      const xy = map.latLngToLayerPoint(place.point)
      const group = clusters.find((g) => g.xy.distanceTo(xy) < 36)
      if (group) group.items.push(place)
      else clusters.push({ xy, items: [place] })
    }
    if (homePin) {
      // The tip of the house always points to home, even among crowded pins.
      const crowded = clusters.some(({ xy }) => origin.distanceTo(xy) < 40)
      homePin.getElement()?.classList.toggle('raised', crowded)
      homePin.getPopup().options.offset = [0, crowded ? -54 : -12]
    }
    for (const { items } of clusters) {
      const multiple = items.length > 1
      const symbol = items.every((p) => p.type === items[0].type) ? icon(items[0].type, 18) : ''
      const marker = L.marker(items[0].point, {
        icon: L.divIcon({
          className: symbol ? 'pin' : 'cluster',
          iconSize: [32, 32],
          html: symbol && multiple ? `${symbol}<b>${items.length}</b>` : symbol || String(items.length),
        }),
        title: multiple ? items.length + ' places' : items[0].name,
      })
      const bounds = L.latLngBounds(items.map((p) => p.point))
      if (multiple && !bounds.getNorthEast().equals(bounds.getSouthWest()) && map.getZoom() < 18) {
        marker.on('click', () => map.fitBounds(bounds, { padding: [50, 50], maxZoom: 18 }))
      } else
        marker.bindPopup(items.map(directions).join(''), {
          closeButton: false,
          minWidth: 190,
          maxWidth: 205,
          maxHeight: 165,
          offset: [0, -12],
        })
      marker.addTo(layer)
    }
  }
  function filter() {
    const term = normalize(query.value.trim())
    clear.hidden = !query.value
    const words = term
      .replace(/\b(gym|restaurant|park|pool|court|trail)s\b/g, '$1')
      .split(/\s+/)
    const group = shortcuts.find((name) => normalize(name) === term)
    rows = group
      ? all.filter((p) => p.group === group)
      : all.filter((p) => words.every((word) => p.text.includes(word)))
    list.innerHTML = rows.map(directions).join('') || '<p class="empty">No places found</p>'
    map.closePopup()
    if (!term && home) map.setView(home, 14.5, { animate: false })
    else if (rows.length)
      map.fitBounds(
        rows.map((row) => row.point),
        {
          paddingTopLeft: [55, 42],
          paddingBottomRight: [36, 42],
          maxZoom: 16,
          animate: false,
        },
      )
    drawPins()
  }
  map.on('zoomend', drawPins)
  if (home) {
    homePin = L.marker(home, {
      title: 'Home',
      zIndexOffset: 500,
      icon: L.divIcon({
        className: 'house',
        iconSize: [36, 36],
        html: '<span>' + icon('house', 20) + '</span>',
      }),
    })
      .bindPopup('Home', { closeButton: false, offset: [0, -12] })
      .addTo(map)
    const control = L.control({ position: 'topright' })
    control.onAdd = () => {
      const button = L.DomUtil.create('button', 'returnHome')
      button.type = 'button'
      button.setAttribute('aria-label', 'Back to home')
      button.innerHTML = icon('house', 19)
      L.DomEvent.disableClickPropagation(button)
      button.onclick = () => {
        query.value = ''
        filter()
      }
      return button
    }
    control.addTo(map)
  }
  filters.innerHTML = shortcuts.map((name) => `<button type="button">${esc(name)}</button>`).join('')
  filters.onmousedown = (e) => e.preventDefault()
  filters.onclick = (e) => {
    const button = e.target.closest('button')
    if (!button) return
    query.value = button.textContent
    query.blur()
    filter()
  }
  query.oninput = filter
  query.form.onsubmit = (e) => {
    e.preventDefault()
    query.blur()
  }
  clear.onclick = () => {
    query.value = ''
    filter()
    query.focus()
  }
  filter()
}
