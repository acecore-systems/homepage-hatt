import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import {
  cleanupExpiredReservations,
  releaseOrderReservations,
} from '../functions/api/shop/_shared.ts'

const past = '2000-01-01T00:00:00.000Z'
const future = '2999-01-01T00:00:00.000Z'

function fixture(t) {
  const sqlite = new DatabaseSync(':memory:')
  t.after(() => sqlite.close())
  const schema = new URL(
    '../migrations/shop/0001_create_shop.sql',
    import.meta.url,
  )
  sqlite.exec(readFileSync(schema, 'utf8'))
  sqlite.exec(`INSERT INTO shop_orders
    (id,subtotal_jpy,total_jpy,payment_status,fulfillment_status,created_at,updated_at)
    VALUES ('fixture-order',0,0,'pending','pending','2000','2000'),
           ('other-order',0,0,'pending','pending','2000','2000')`)
  sqlite.exec("INSERT INTO shop_stock VALUES ('fixture-product',300,0,'2000')")
  const reservation = sqlite.prepare(`INSERT INTO shop_stock_reservations
    (id,order_id,product_slug,quantity,status,expires_at,created_at)
    VALUES (?,?,'fixture-product',?,'active',?,'2000')`)
  function reserve(id, quantity, expiry, order = 'fixture-order') {
    reservation.run(id, order, quantity, expiry)
    sqlite.prepare('UPDATE shop_stock SET reserved=reserved+?').run(quantity)
  }
  const reserved = () =>
    sqlite.prepare('SELECT reserved FROM shop_stock').get().reserved
  let batches = 0
  const db = {
    prepare(query) {
      return {
        bind: (...params) => ({
          run: () => sqlite.prepare(query).run(...params),
          first: async () => sqlite.prepare(query).get(...params) ?? null,
          all: async () => ({ results: sqlite.prepare(query).all(...params) }),
        }),
      }
    },
    async batch(writes) {
      batches += 1
      sqlite.exec('BEGIN')
      try {
        const result = writes.map((stmt) => stmt.run())
        sqlite.exec('COMMIT')
        return result
      } catch (error) {
        sqlite.exec('ROLLBACK')
        throw error
      }
    },
  }
  return { sqlite, reserve, reserved, db, batches: () => batches }
}

test('expiry cleanup releases at most 100 reservations in one batch', async (t) => {
  const { db, sqlite, reserve, reserved, batches } = fixture(t)
  for (let i = 0; i < 102; i += 1) reserve('expired-' + i, 2, past)
  reserve('future', 4, future)
  await cleanupExpiredReservations(db)
  assert.equal(batches(), 1)
  assert.equal(reserved(), 8)
  const released = () =>
    sqlite
      .prepare(
        "SELECT count(*) n FROM shop_stock_reservations WHERE status='released'",
      )
      .get().n
  assert.equal(released(), 100)
  await cleanupExpiredReservations(db)
  assert.equal(released(), 102)
  await cleanupExpiredReservations(db)
  assert.equal(batches(), 2)
  assert.equal(reserved(), 4)
  assert.equal(
    sqlite.prepare('SELECT available FROM shop_stock').get().available,
    300,
  )
})

test('cancellation does not decrement stock twice if expiry won the race', async (t) => {
  const { db, reserve, reserved } = fixture(t)
  reserve('expired', 2, past)
  reserve('retained', 4, future, 'other-order')
  // A previously chosen cancellation row becomes stale just before its batch.
  const baseBatch = db.batch
  db.batch = async (statements) => {
    await cleanupExpiredReservations({ ...db, batch: baseBatch })
    return baseBatch(statements)
  }
  await releaseOrderReservations(db, 'fixture-order')
  assert.equal(reserved(), 4)
})
