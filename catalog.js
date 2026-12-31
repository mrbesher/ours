import { stores } from './public/stores.js'

// Fictional examples. Use a barcode for id to enable scanning. Prices are in cents.
// Add translations or synonyms in terms. Group alternatives by title.
const products = [
  { id: 'milk', title: 'Milk', name: 'Whole milk 1 L', terms: 'lait leche', department: 'Dairy',
    offers: [{ store: 'market', price: 180, aisle: '2' }, { store: 'pantry', price: 165, aisle: '4' }] },
  { id: 'eggs', title: 'Eggs', name: 'Large eggs 6 pcs', terms: 'oeufs huevos', department: 'Dairy',
    offers: [{ store: 'market', price: 220, aisle: '2' }] },
  { id: 'organic-eggs', title: 'Organic Eggs', name: 'Organic eggs 6 pcs', terms: 'oeufs huevos', department: 'Dairy',
    offers: [{ store: 'pantry', price: 245, aisle: '4' }] },
  { id: 'bread', title: 'Bread', name: 'Sourdough bread 500 g', terms: 'pain pan', department: 'Bakery',
    offers: [{ store: 'pantry', price: 270 }, { store: 'market', price: 290 }] },
  { id: 'cookies', title: 'Biscuit', name: 'Oat biscuits with chocolate 200 g', terms: 'galletas avena', department: 'Snacks',
    offers: [{ store: 'market', price: 195 }, { store: 'pantry', price: 220 }] },
]

export function catalog(key) {
  if (key === 'all') return products
  if (!Object.hasOwn(stores, key)) return null
  return products.flatMap(({ offers, ...product }) => {
    const offer = offers.find((o) => o.store === key)
    return offer ? [{ ...product, price: offer.price, aisle: offer.aisle }] : []
  })
}
