export { SharedExpenses } from './shared.js'
import { stores } from './public/stores.js'
import { catalog } from './catalog.js'
import { nearby } from './places.js'
import { account, auth } from './auth.js'
const respond = (body, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
const reject = () => respond(null, 400)

async function list(request, db) {
  if (request.method === 'POST') {
    const { id, quantity, bought, product, purchase, replace } = await request.json()
    if (typeof id !== 'string' || !/^[a-zA-Z0-9-]{1,60}$/.test(id)) return reject()
    const now = Date.now()
    const count = Number.isInteger(quantity) && quantity >= 1 && quantity <= 999
    if (product) {
      if (
        !count ||
        typeof product.name !== 'string' ||
        !product.name.trim() ||
        product.name.length > 240 ||
        JSON.stringify(product).length > 1800
      )
        return reject()
      if (replace) {
        const result = await db
          .prepare('UPDATE items SET product=?,quantity=?,updated=? WHERE id=? AND bought=0 AND updated=?')
          .bind(JSON.stringify(product), quantity, now, id, replace)
          .run()
        if (!result.meta.changes) return respond(null, 409)
      } else
        await db
          .prepare(
            `INSERT INTO items (id,product,quantity,added,updated) VALUES (?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET product=excluded.product,quantity=excluded.quantity,bought=0,updated=excluded.updated`,
          )
          .bind(id, JSON.stringify(product), quantity, now, now)
          .run()
    } else if (quantity === 0) {
      await db.prepare('DELETE FROM items WHERE id=?').bind(id).run()
    } else if (count) {
      await db.prepare('UPDATE items SET quantity=?,updated=? WHERE id=?').bind(quantity, now, id).run()
    } else if (typeof bought === 'boolean') {
      const snapshot = JSON.stringify(purchase || null)
      if (snapshot.length > 1800) return reject()
      await db
        .prepare(
          "UPDATE items SET bought=?,updated=?,product=json_set(product,'$.purchase',json(?)) WHERE id=?",
        )
        .bind(+bought, now, snapshot, id)
        .run()
    } else return reject()
  }
  const { results } = await db.prepare('SELECT * FROM items ORDER BY added,id').all()
  return respond(results.map((row) => ({ ...row, product: JSON.parse(row.product) })))
}

async function settleReceipts(db, { trips, ownerShare, action }, actor) {
  if (!Array.isArray(trips) || !trips.length) return reject()
  if (action === 'archive') ownerShare = null
  else if (!Number.isSafeInteger(ownerShare) || ownerShare < 0) return reject()
  const id = crypto.randomUUID()
  const selection = JSON.stringify(trips)
  // A saved split keeps the exact reviewed versions together until payment or undo.
  const match = `settlement IS NULL AND (id,revision) IN
    (SELECT json_extract(value,'$[0]'),json_extract(value,'$[1]') FROM json_each(?))`
  const [saved] = await db.batch([
    db
      .prepare(
        `INSERT INTO receipt_settlements (id, settled, ownerShare, actor)
      SELECT ?,?,?,? FROM (
        SELECT count(*) AS n, min(payer) AS assigned, sum(total) AS amount FROM receipts WHERE ${match}
      ) WHERE n=? AND (? IS NULL OR (assigned>0 AND amount>=?))`,
      )
      .bind(id, action === 'split' ? 0 : Date.now(), ownerShare, actor, selection, trips.length, ownerShare, ownerShare),
    db
      .prepare(
        `UPDATE receipts SET settlement=?, revision=revision+1 WHERE ${match}
      AND EXISTS(SELECT 1 FROM receipt_settlements WHERE id=?)`,
      )
      .bind(id, selection, id),
  ])
  return saved.meta.changes ? respond(true) : respond(null, 409)
}

async function receipts(request, db, actor) {
  if (request.method === 'GET') {
    const params = new URL(request.url).searchParams
    if (params.has('frequent')) {
      // Count a product once per shopping trip, even when several packs were bought.
      const { results } = await db
        .prepare(
          `SELECT r.store, json_extract(item.value,'$.product.id') AS id
        FROM (SELECT id, store, products, purchased FROM receipts WHERE products!='[]'
          ORDER BY purchased DESC LIMIT 30) r, json_each(r.products) item
        WHERE json_extract(item.value,'$.product.id') IS NOT NULL
        GROUP BY r.id, 2 ORDER BY r.purchased DESC`,
        )
        .all()
      return respond(results)
    }
    if (params.has('archive')) {
      const { results } = await db
        .prepare(
          `SELECT s.*, count(*) AS trips, sum(r.total) AS total,
        sum(COALESCE(r.ownerPaid,CASE WHEN r.payer=1 THEN r.total ELSE 0 END)) AS ownerPaid
        FROM receipt_settlements s JOIN receipts r ON r.settlement=s.id
        WHERE s.settled>0 GROUP BY s.id ORDER BY s.settled DESC`,
        )
        .all()
      return respond(results)
    }
    const { results } = await db
      .prepare(
        `SELECT r.*, s.settled, s.ownerShare FROM receipts r
         LEFT JOIN receipt_settlements s ON s.id=r.settlement
         WHERE r.settlement IS ?1 OR (?1 IS NULL AND s.settled=0) ORDER BY purchased DESC`,
      )
      .bind(params.get('settlement'))
      .all()
    return respond(results.map((r) => ({ ...r, products: JSON.parse(r.products) })))
  }
  if (request.method !== 'POST') return reject()
  const data = await request.json()
  const { id, total, store, versions, tripId, payer, revision = 0 } = data
  if (['split', 'settle', 'archive'].includes(data.action)) return settleReceipts(db, data, actor)
  if (data.action === 'finish') {
    if (typeof id !== 'string') return reject()
    const result = await db
      .prepare('UPDATE receipt_settlements SET settled=?,actor=? WHERE id=? AND settled=0')
      .bind(Date.now(), actor, id)
      .run()
    return result.meta.changes ? respond(true) : respond(null, 409)
  }
  if (data.action === 'delete') {
    if (typeof id !== 'string' || !Number.isSafeInteger(data.revision)) return reject()
    const result = await db
      .prepare('DELETE FROM receipts WHERE id=? AND settlement IS NULL AND revision=?')
      .bind(id, revision)
      .run()
    return result.meta.changes ? respond(true) : respond(null, 409)
  }
  if (data.action === 'reopen') {
    if (typeof id !== 'string') return reject()
    // A stale Undo split must never reopen a payment confirmed on another device.
    const state = data.settled === 0 ? 'settled=0' : 'settled>0'
    const [opened] = await db.batch([
      db.prepare(`UPDATE receipts SET settlement=NULL, revision=revision+1, actor=?
        WHERE settlement=(SELECT id FROM receipt_settlements WHERE id=? AND ${state})`).bind(actor, id),
      db.prepare(`DELETE FROM receipt_settlements WHERE id=? AND ${state}`).bind(id),
    ])
    return opened.meta.changes ? respond(true) : respond(null, 409)
  }
  if (data.label !== undefined && (typeof data.label !== 'string' || data.label.length > 60)) return reject()
  const label = data.label?.trim()
  if (!Number.isSafeInteger(total) || total < 0 || total > 9999999) return reject()
  if (payer !== undefined && payer !== 1 && payer !== 2 && !(id && payer === 3)) return reject()
  if (id) {
    if (!Number.isSafeInteger(revision)) return reject()
    const result = await db
      .prepare(
        `UPDATE receipts SET total=?1,payer=CASE WHEN ?2 IN (1,2) THEN ?2 ELSE payer END,
        ownerPaid=CASE WHEN ?2 IN (1,2) THEN NULL ELSE ownerPaid END,
        label=COALESCE(?3,label),actor=?4,revision=revision+1
      WHERE id=?5 AND settlement IS NULL AND revision=?6
        AND (?2 IN (1,2) OR ownerPaid<?1 OR (?2 IS NULL AND ownerPaid IS NULL))
        AND (ownerPaid IS NULL OR ?2=3 OR ownerPaid=?7)`,
      )
      .bind(total, payer ?? null, label ?? null, actor, id, revision, data.priorPaid ?? null)
      .run()
    return result.meta.changes ? respond(true) : respond(null, 409)
  }
  if (tripId) {
    if (
      typeof tripId !== 'string' ||
      !/^[a-f0-9-]{36}$/.test(tripId) ||
      versions ||
      !total ||
      (store !== 'other' && !Object.hasOwn(stores, store))
    )
      return reject()
    // A retry after a lost response must not record a second trip.
    const result = await db
      .prepare(
        "INSERT OR IGNORE INTO receipts (id,store,total,purchased,payer,label,actor,products) VALUES (?,?,?,?,?,?,?,'[]')",
      )
      .bind(tripId, store, total, Date.now(), payer ?? 0, label || '', actor)
      .run()
    if (!result.meta.changes) {
      const previous = await db
        .prepare('SELECT total,store,payer,label FROM receipts WHERE id=?')
        .bind(tripId)
        .first()
      if (
        previous?.total !== total ||
        previous.store !== store ||
        previous.payer !== (payer ?? 0) ||
        previous.label !== (label || '')
      )
        return respond(null, 409)
    }
    return respond(true)
  }
  if (!Object.hasOwn(stores, store) || !Array.isArray(versions) || !versions.length) return reject()
  const receipt = crypto.randomUUID()
  const selection = JSON.stringify(versions)
  // Archive only the exact rows reviewed on this phone, in a single transaction.
  const match = `bought=1 AND (id,updated) IN
    (SELECT json_extract(value,'$[0]'),json_extract(value,'$[1]') FROM json_each(?))`
  const [saved] = await db.batch([
    db
      .prepare(
        `INSERT INTO receipts (id,store,total,purchased,payer,actor,products) SELECT ?,?,?,?,?,?,json_group_array(json_object(
      'product',json(COALESCE(json_extract(product,'$.purchase'),product)), 'quantity',quantity))
      FROM items WHERE ${match} HAVING COUNT(*)=?`,
      )
      .bind(receipt, store, total, Date.now(), payer ?? 0, actor, selection, versions.length),
    db
      .prepare(`DELETE FROM items WHERE ${match} AND EXISTS(SELECT 1 FROM receipts WHERE id=?)`)
      .bind(selection, receipt),
  ])
  return saved.meta.changes ? respond(true) : respond(null, 409)
}

async function bills(request, db, actor) {
  if (request.method === 'GET') {
    const { results } = await db
      .prepare("SELECT * FROM bills ORDER BY settled, due='', due, updated DESC")
      .all()
    return respond(results)
  }
  if (request.method !== 'POST') return reject()
  const { id, updated, remove, name, total, ownerShare, payer, due, settled, priorPaid } = await request.json()
  if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id) || !Number.isSafeInteger(updated)) return reject()
  let result
  if (remove === true) {
    result = await db.prepare('DELETE FROM bills WHERE id=? AND updated=?').bind(id, updated).run()
  } else {
    if (
      typeof name !== 'string' ||
      !name.trim() ||
      name.length > 60 ||
      !Number.isInteger(total) ||
      total < 1 ||
      total > 99999999 ||
      !Number.isInteger(ownerShare) ||
      ownerShare < 0 ||
      ownerShare > total ||
      (![0, 1, 2].includes(payer) && !(updated && payer === 3)) ||
      typeof due !== 'string' ||
      (due && !/^\d{4}-\d\d-\d\d$/.test(due)) ||
      ![0, 1].includes(settled) ||
      (settled && !payer)
    )
      return reject()
    const values = [
      name.trim(),
      total,
      ownerShare,
      payer,
      due,
      settled,
      Math.max(Date.now(), updated + 1),
      actor,
      id,
    ]
    result = updated
      ? await db
          .prepare(
            `UPDATE bills SET name=?1,total=?2,ownerShare=?3,
             payer=CASE WHEN ?4=3 THEN payer ELSE ?4 END,ownerPaid=CASE WHEN ?4=3 THEN ownerPaid END,due=?5,settled=?6,updated=?7,actor=?8,
             paidAt=CASE WHEN ?4=0 THEN NULL WHEN payer=?4 OR ?4=3 THEN COALESCE(paidAt,?7) ELSE ?7 END,
             settledAt=CASE WHEN ?6=1 THEN CASE WHEN payer=?4 OR ?4=3 THEN COALESCE(settledAt,?7) ELSE ?7 END END
             WHERE id=?9 AND updated=?10 AND (?4<>3 OR ownerPaid<?2)
             AND (ownerPaid IS NULL OR ?4=3 OR ownerPaid=?11)`,
          )
          .bind(...values, updated, priorPaid ?? null)
          .run()
      : await db
          .prepare(
            `INSERT OR IGNORE INTO bills (name,total,ownerShare,payer,due,settled,updated,actor,id,paidAt,settledAt)
             VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,CASE WHEN ?4>0 THEN ?7 END,CASE WHEN ?6=1 THEN ?7 END)`,
          )
          .bind(...values)
          .run()
  }
  return result.meta.changes ? respond(true) : respond(null, 409)
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url)
    const url = new URL(request.url)
    if (env.ALLOWED_HOST && url.hostname !== env.ALLOWED_HOST) return respond(null, 403)
    if (request.method !== 'GET' && request.headers.get('Origin') !== url.origin) return respond(null, 403)
    const member = await account(request, env.DB)
    if (pathname.startsWith('/auth/')) return auth(request, env.DB, member, env.LOGIN_LIMIT)
    if (!member) return respond(null, 401)
    if (pathname.startsWith('/catalog/')) {
      const products = catalog(pathname.slice('/catalog/'.length))
      return products ? respond(products) : respond(null, 404)
    }
    if (pathname === '/bills') return bills(request, env.DB, member)
    if (pathname === '/nearby') return respond(nearby(env))
    if (pathname === '/receipts') return receipts(request, env.DB, member)
    if (pathname === '/items') return list(request, env.DB)
    return respond(null, 404)
  },
}
