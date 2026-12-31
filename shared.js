import { WorkerEntrypoint } from 'cloudflare:workers'

// Named service binding only. The connected account is the first household member.
// No HTTP routes expose these methods or accept a caller-supplied member ID.
export class SharedExpenses extends WorkerEntrypoint {
  async snapshot() {
    const { results } = await this.env.DB.prepare(
      `
      SELECT 'b:'||id AS key, name AS label, total, ownerShare AS mine,
        COALESCE(ownerPaid,CASE WHEN payer=1 THEN total ELSE 0 END) AS paid, paidAt AS purchased,
        COALESCE(settledAt,0) AS settled, actor
      FROM bills WHERE payer>0 AND actor>0
      UNION ALL
      SELECT 's:'||group_concat(r.id,',' ORDER BY r.id),
        CASE WHEN count(*)=1 THEN COALESCE(NULLIF(MAX(r.label),''),'Groceries') ELSE 'Shared receipts' END,
        sum(r.total),s.ownerShare,sum(COALESCE(r.ownerPaid,CASE WHEN r.payer=1 THEN r.total ELSE 0 END)),
        max(r.purchased),s.settled,
        CASE WHEN s.actor=2 OR max(r.actor)=2 THEN 2 ELSE 1 END
      FROM receipt_settlements s JOIN receipts r ON r.settlement=s.id
      WHERE s.actor>0 AND s.ownerShare IS NOT NULL GROUP BY s.id
      UNION ALL
      SELECT 'r:'||id,COALESCE(NULLIF(label,''),'Groceries'),total,NULL,COALESCE(ownerPaid,total),purchased,0,actor
      FROM receipts WHERE settlement IS NULL AND actor>0 AND payer=1 AND total>0
      ORDER BY key`,
    ).all()
    return results
  }

  // Older Honne versions only send single-payer, open purchases.
  create(draft) {
    return this.createPayment({ ...draft, paid: draft.total, settled: false })
  }

  async createPayment({ id, kind, label, total, mine, date, paid, settled }) {
    if (
      typeof id !== 'string' ||
      !/^[a-f0-9-]{36}$/.test(id) ||
      !['bill', 'receipt'].includes(kind) ||
      typeof label !== 'string' ||
      !label.trim() ||
      label.length > 60 ||
      !Number.isSafeInteger(total) ||
      total < 1 ||
      total > (kind === 'bill' ? 99999999 : 9999999) ||
      !Number.isSafeInteger(mine) ||
      mine < 0 ||
      mine > total ||
      !Number.isSafeInteger(paid) ||
      paid < 0 ||
      paid > total ||
      typeof settled !== 'boolean' ||
      typeof date !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date)
    )
      return false
    const purchased = Date.parse(date + 'T12:00Z')
    if (!Number.isFinite(purchased) || new Date(purchased).toISOString().slice(0, 10) !== date) return false
    const db = this.env.DB
    const payer = paid === 0 ? 2 : 1
    const ownerPaid = paid > 0 && paid < total ? paid : null
    if (kind === 'bill') {
      const [, check] = await db.batch([
        db
          .prepare(
            `INSERT OR IGNORE INTO bills
          (id,name,total,ownerShare,payer,ownerPaid,due,settled,updated,actor,paidAt,settledAt)
          VALUES (?,?,?,?,?,?,'',?,?,1,?,?)`,
          )
          .bind(
            id,
            label,
            total,
            mine,
            payer,
            ownerPaid,
            Number(settled),
            Date.now(),
            purchased,
            settled ? purchased : null,
          ),
        db
          .prepare(
            `SELECT 1 FROM bills WHERE id=? AND name=? AND total=? AND ownerShare=?
          AND paidAt=? AND payer=? AND ownerPaid IS ? AND settled=?`,
          )
          .bind(id, label, total, mine, purchased, payer, ownerPaid, Number(settled)),
      ])
      return check.results.length === 1
    }
    const closed = settled ? purchased : 0
    const [, , check] = await db.batch([
      db
        .prepare(
          `INSERT OR IGNORE INTO receipt_settlements(id,settled,ownerShare,actor)
        SELECT ?1,?2,?3,1 WHERE NOT EXISTS (SELECT 1 FROM receipts WHERE id=?1)`,
        )
        .bind(id, closed, mine),
      db
        .prepare(
          `INSERT OR IGNORE INTO receipts(id,store,total,purchased,products,payer,settlement,label,actor,ownerPaid)
        SELECT ?1,'other',?2,?3,'[]',?4,?1,?5,1,?6 WHERE EXISTS
          (SELECT 1 FROM receipt_settlements WHERE id=?1 AND actor=1 AND settled=?7 AND ownerShare=?8)`,
        )
        .bind(id, total, purchased, payer, label, ownerPaid, closed, mine),
      db
        .prepare(
          `SELECT 1 FROM receipts r JOIN receipt_settlements s ON s.id=r.settlement
        WHERE r.id=? AND r.label=? AND r.total=? AND r.purchased=? AND r.payer=? AND r.ownerPaid IS ?
          AND s.ownerShare=? AND s.settled=?`,
        )
        .bind(id, label, total, purchased, payer, ownerPaid, mine, closed),
    ])
    return check.results.length === 1
  }
}
