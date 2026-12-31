import { makeSearch, productKey } from './search.js'

// Build each index off the UI thread, only when that scope is used.
let lookup, latest
self.onmessage = async ({ data: { query, limit, barcode, store } }) => {
  latest = query
  try {
    if (!lookup)
      lookup = fetch('/catalog/all').then(async (response) => {
        if (!response.ok) throw Error()
        const data = await response.json()
        if (barcode) {
          const key = productKey({ id: barcode }, store)
          return data.find((p) => p.id === barcode && productKey(p, p.offers[0].store) === key)
        }
        return makeSearch(data.map((p) => Object.assign(p, p.offers[0])))
      })
    const find = await lookup
    if (barcode) return self.postMessage({ product: find })
    if (query !== latest) return
    const items = find(query, limit || Infinity)
    self.postMessage({
      query,
      limit,
      items,
    })
  } catch {
    lookup = null
    self.postMessage({ query, limit, items: [], failed: true })
  }
}
