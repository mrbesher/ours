const aliases = {
  lightbulb: 'bulb',
  lightbulbs: 'bulb',
  batteries: 'battery',
  matches: 'match',
  cilantro: 'coriander',
  aubergine: 'eggplant',
  courgette: 'zucchini',
  yoghurt: 'yogurt',
  yoghourt: 'yogurt',
  pitta: 'pita',
  humus: 'hummus',
  tahina: 'tahini',
  garbanzo: 'chickpea',
  minced: 'ground',
  mince: 'ground',
  scallion: 'spring',
  tp: 'toilet',
  chilli: 'chili',
  coriandar: 'coriander',
  potatoes: 'potato',
  tomatoes: 'tomato',
  strawberries: 'strawberry',
  blueberries: 'blueberry',
  raspberries: 'raspberry',
  oats: 'oat',
  oatmeal: 'oat',
  choc: 'chocolate',
  cookie: 'biscuit',
  cookies: 'biscuit',
}
function words(text = '') {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/\b(\d+)[ -]?(?:pack|pcs|pieces|kpl)\b/g, '$1')
    .replace(/(\d)[,.](\d)/g, '$1_$2')
    .replace(/(\d)\s*(liters?|litres?)\b/g, '$1l')
    .replace(/\b(e|gu)\s+(14|27|10)\b/g, '$1$2')
    .replace(/(\d) +(kg|g|ml|l|cl)\b/g, '$1$2')
    .replace(/(lactose|gluten)free/g, '$1 free')
    .split(/[^\p{L}\p{N}_]+/u)
    .filter(Boolean)
    .map((w) => (Object.hasOwn(aliases, w) ? aliases[w] : w.length > 3 ? w.replace(/([^s])s$/, '$1') : w))
}

// One insertion, deletion, substitution or adjacent transposition.
function near(a, b) {
  if (a.length < 4 || Math.abs(a.length - b.length) > 1) return false
  if (a.length > b.length) [a, b] = [b, a]
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  if (a.length !== b.length) return a.slice(i) === b.slice(i + 1)
  return (
    a.slice(i + 1) === b.slice(i + 1) ||
    (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2))
  )
}
// Give the same product a stable ID across all stores.
export function productKey(p) {
  return p.id
}

export function makeSearch(products) {
  const index = products.map((p) => {
    const tokens = new Set(words(p.name + ' ' + (p.terms || '')))
    tokens.add(String(p.id))
    return {
      p,
      title: words(p.title),
      tokens: [...tokens],
    }
  })
  return function search(text, limit = 20) {
    const query = words(text).filter((term) => !['with', 'and'].includes(term))
    if (!query.length) return []
    const results = []
    const bulb = query.some((q) => /^(e14|e27|gu10|g9|g4)$/.test(q))
    const led = query.includes('led')
    for (const { p, title, tokens } of index) {
      if (bulb && p.title !== 'Light bulb') continue
      if (led && !/\bled\b/i.test(p.name)) continue
      let score = 0
      for (const q of query) {
        if (title.includes(q)) score += 16
        else if (tokens.includes(q)) score += 12
        else if (!/\d/.test(q) && tokens.some((t) => t.startsWith(q))) score += 8
        else if (!/\d/.test(q) && title.some((t) => near(q, t))) score += 10
        else if (q.length >= 6 && !/\d/.test(q) && tokens.some((t) => near(q, t))) score += 4
        else {
          score = 0
          break
        }
      }
      if (!score) continue
      if (title.length && title.every((t) => query.includes(t) || t === 'organic')) score += 4
      if (query.includes('milk') && /^(Organic )?(Semi-skimmed milk|Skim milk|Whole milk)$/.test(p.title))
        score += 4
      if (query.includes('milk') && p.department && p.department !== 'Dairy' && !query.includes('oat'))
        score -= 3
      if (query.length === 1 && query[0] === 'cream' && /^(Cooking|Whipping) cream$/.test(p.title)) score += 4
      if (query.includes('oil') && p.department && p.department !== 'Pantry') score -= 3
      if (query.length === 1 && query[0] === 'bread' && p.department === 'Bakery') score += 4
      if (p.rank < 0) score -= 3
      results.push({ p, score, price: unitPrice(p) })
    }
    return results
      .sort(
        (a, b) =>
          Number(!!a.p.archived) - Number(!!b.p.archived) ||
          b.score - a.score ||
          comparePrice(a.p, b.p, a.price, b.price) ||
          b.p.rank - a.p.rank ||
          a.p.name.length - b.p.name.length,
      )
      .slice(0, limit)
      .map((r) => r.p)
  }
}

export function pack(p) {
  const text = p.name.toLowerCase().replace(/(\d),(\d)/g, '$1.$2')
  const count =
    text.match(/(\d+)\s*(?:kpl|pcs|rl|rll)\b/) ||
    (/eggs/i.test(p.title) && text.match(/\b(?:xl|[sml])\s*(\d{1,2})\b/))
  // Model codes such as T25L and T22 CL are not liquid volumes.
  const size =
    p.title === 'Light bulb'
      ? null
      : text.match(/\b[en]?(?:(\d+)\s*(?:kpl\s*)?[×x]\s*)?(\d+(?:\.\d+)?)\s*(kg|g|l|dl|cl|ml)\b/)
  const unit = size && (size[3].endsWith('l') ? 'ml' : 'g')
  const amount =
    size &&
    Number(size[1] || 1) * Number(size[2]) * { kg: 1000, g: 1, l: 1000, dl: 100, cl: 10, ml: 1 }[size[3]]
  const socket = text.match(/\b(e14|e27|gu10|g4|g9|gu5\.3)\b/)?.[1]
  return { count: count ? Number(count[1]) : 0, unit, amount, socket }
}

// Compare unrounded cents within one unit. A carton of eggs is priced per egg.
export function unitPrice(p) {
  if (p.price == null) return p.comparison || null
  const { count, amount, unit } = pack(p)
  if (p.title === 'Light bulb') return { value: p.price / (count || 1), unit: 'pc' }
  const bags = /Trash bags|Freezer bags/.test(p.title)
  if (count && (bags || /Eggs|Batteries|Toilet paper|Paper towels|Dishwasher tablets|Diapers/i.test(p.title)))
    return { value: p.price / count, unit: 'pc' }
  if (p.comparison) return p.comparison
  if (amount && !bags && p.title !== 'Frying pan')
    return { value: (p.price * 1000) / amount, unit: unit === 'g' ? 'kg' : 'L' }
  if (count) return { value: p.price / count, unit: 'pc' }
  return null
}
function comparePrice(a, b, x = unitPrice(a), y = unitPrice(b)) {
  if (!x || !y) return Number(!!y) - Number(!!x) || (a.price ?? Infinity) - (b.price ?? Infinity)
  return x.unit.localeCompare(y.unit) || x.value - y.value
}

// Prefer the same product type and pack. Never substitute without a tap.
export function similar(source, products) {
  const type = (p) => p.title?.replace(/^Organic /, '')
  const title = type(source)
  if (!title || /^(Fruit|Vegetables|Root vegetables|Herbs|Mince|Cat food|Dog food)$/.test(title)) return []
  const base = pack(source)
  const relative = (a, b) => (a && b ? Math.abs(Math.log(a / b)) : a === b ? 0 : 1)
  const original = new Set(words(source.name))
  const options = []
  for (const p of products) {
    if (p.id === source.id || type(p) !== title || p.price == null || p.archived) continue
    const other = pack(p)
    if (base.socket && other.socket !== base.socket) continue
    if (source.department && p.department && source.department !== p.department && title !== 'Light bulb')
      continue
    if (title === 'Light bulb' && !base.socket) continue
    if (title === 'Eggs' && !other.count) continue
    if (
      title === 'Batteries' &&
      source.name.match(/\b(?:AAA?|CR\d+)\b/i)?.[0] !== p.name.match(/\b(?:AAA?|CR\d+)\b/i)?.[0]
    )
      continue
    const overlap = words(p.name).filter((w) => original.has(w)).length
    const score =
      relative(base.count, other.count) * 100 +
      relative(base.amount, other.amount) * 10 +
      (base.unit !== other.unit ? 10 : 0) +
      (p.title === source.title ? 0 : 2) -
      Math.min(5, overlap) * 0.25
    options.push({ p, score })
  }
  return options.sort((a, b) => a.score - b.score || comparePrice(a.p, b.p)).map((x) => x.p)
}
