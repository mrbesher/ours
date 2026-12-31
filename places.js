import { stores } from './public/stores.js'

// HOME_POINT is [latitude, longitude]. PLACES is an array of objects with
// point, name, address, group, type and optional detail, tags and store key.
export function nearby(env) {
  const home = JSON.parse(env.HOME_POINT || 'null')
  const places = Object.create(null)
  const distances = {}
  function distance([lat, lng]) {
    if (!home) return ''
    const dx = (lng - home[1]) * Math.cos(((lat + home[0]) * Math.PI) / 360)
    const km = 111.195 * Math.hypot(lat - home[0], dx)
    return km < 1 ? Math.round(km * 20) * 50 + ' m' : km.toFixed(1) + ' km'
  }
  for (const p of JSON.parse(env.PLACES || '[]')) {
    const d = distance(p.point)
    const [name, address] = stores[p.store] || []
    if (name) distances[p.store] = d
    const group = p.group || (name ? 'Groceries' : 'Places')
    const rows = places[group] ??= []
    rows.push([p.point, p.name || name, p.address || address || '', d, p.detail, p.tags, p.type || (name ? 'bag' : 'pin')])
  }
  return { home, distances, places }
}
