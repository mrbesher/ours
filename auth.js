import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyRegistrationResponse,
  verifyAuthenticationResponse,
} from '@simplewebauthn/server'

const duration = 365 * 86400
const token = () => crypto.randomUUID() + crypto.randomUUID()
const hash = async (value) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))), (x) =>
    x.toString(16).padStart(2, '0'),
  ).join('')
const json = (value, status = 200, cookie) =>
  Response.json(value, {
    status,
    headers: { 'Cache-Control': 'no-store', ...(cookie ? { 'Set-Cookie': cookie } : {}) },
  })
const denied = () => json(null, 401)
const cookie = (name, id, age) =>
  `__Host-${name}=${id}; Path=/; Max-Age=${age}; Secure; HttpOnly; SameSite=Lax`
function getCookie(request, name) {
  const prefix = '__Host-' + name + '='
  return (
    request.headers
      .get('Cookie')
      ?.split('; ')
      .find((x) => x.startsWith(prefix))
      ?.slice(prefix.length) || ''
  )
}
export async function account(request, db) {
  const id = getCookie(request, 'ours')
  if (!id) return null
  return db
    .prepare('SELECT member FROM sessions WHERE id=? AND expires>?')
    .bind(await hash(id), Date.now())
    .first('member')
}

// Password work starts in the browser. The stored verifier gets its own random salt.
async function verifier(proof, salt) {
  const encoder = new TextEncoder()
  const key = await crypto.subtle.importKey('raw', encoder.encode(proof), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: encoder.encode(salt), iterations: 100000 },
    key,
    256,
  )
  return btoa(String.fromCharCode(...new Uint8Array(bits)))
}

async function passwordAuth(request, db, member, setup) {
  if (setup && !member) return denied()
  const { username, proof } = await request.json()
  if (
    typeof username !== 'string' ||
    !/^[a-z0-9._-]{3,32}$/.test(username) ||
    typeof proof !== 'string' ||
    !/^[a-zA-Z0-9+/]{43}=$/.test(proof)
  )
    return denied()
  if (setup) {
    const salt = token()
    const result = await db
      .prepare(
        `INSERT OR IGNORE INTO passwords (member,username,salt,verifier)
     SELECT member,?,?,? FROM sessions WHERE id=? AND member=? AND expires>?`,
      )
      .bind(
        username,
        salt,
        await verifier(proof, salt),
        await hash(getCookie(request, 'ours')),
        member,
        Date.now(),
      )
      .run()
    return result.meta.changes ? json(true) : json(null, 409)
  }
  const row = await db.prepare('SELECT * FROM passwords WHERE username=?').bind(username).first()
  const check = await verifier(proof, row?.salt || token())
  const encoder = new TextEncoder()
  if (!row || !crypto.subtle.timingSafeEqual(encoder.encode(check), encoder.encode(row.verifier)))
    return denied()
  const session = token()
  const result = await db
    .prepare('INSERT INTO sessions SELECT ?,member,? FROM passwords WHERE member=? AND verifier=?')
    .bind(await hash(session), Date.now() + duration * 1000, row.member, row.verifier)
    .run()
  return result.meta.changes ? json(true, 200, cookie('ours', session, duration)) : denied()
}

export async function auth(request, db, member, limiter) {
  const { hostname: rpID, origin, pathname } = new URL(request.url)
  const now = Date.now()
  if (pathname === '/auth/me') {
    if (!member) return denied()
    const { results } = await db
      .prepare('SELECT id,name,credential_id IS NOT NULL AS ready FROM members ORDER BY id')
      .all()
    const username = await db
      .prepare('SELECT username FROM passwords WHERE member=?')
      .bind(member)
      .first('username')
    return json({
      id: member,
      username,
      names: results.map((r) => r.name),
      passkey: !!results[member - 1].ready,
    })
  }
  if (request.method !== 'POST' || request.headers.get('Origin') !== origin) return denied()
  if (['/auth/login', '/auth/setup', '/auth/pair'].includes(pathname)) {
    const { success } = await limiter.limit({ key: request.headers.get('CF-Connecting-IP') || 'local' })
    if (!success) return json(null, 429)
    if (pathname !== '/auth/pair') return passwordAuth(request, db, member, pathname === '/auth/setup')
  }
  if (pathname === '/auth/pair') {
    if (member) return denied()
    const secret = token()
    const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 100000000).padStart(8, '0')
    const [, created] = await db.batch([
      db.prepare('DELETE FROM pairing WHERE expires<?').bind(now),
      db
        .prepare('INSERT OR IGNORE INTO pairing (code,secret,expires) VALUES (?,?,?)')
        .bind(code, await hash(secret), now + 300000),
    ])
    return created.meta.changes ? json(code, 200, cookie('pair', secret, 300)) : json(null, 409)
  }
  if (pathname === '/auth/approve') {
    if (!member) return denied()
    const { code } = await request.json()
    if (typeof code !== 'string' || !/^\d{8}$/.test(code)) return denied()
    const result = await db
      .prepare('UPDATE pairing SET session=? WHERE code=? AND expires>? AND session IS NULL')
      .bind(await hash(getCookie(request, 'ours')), code, now)
      .run()
    return result.meta.changes ? json(true) : json(null, 409)
  }
  if (pathname === '/auth/claim') {
    const secret = getCookie(request, 'pair')
    if (!secret || member) return denied()
    const digest = await hash(secret)
    const pair = await db
      .prepare('SELECT session FROM pairing WHERE secret=? AND expires>?')
      .bind(digest, now)
      .first()
    if (!pair) return denied()
    if (!pair.session) return json(false)
    const session = token()
    const [created] = await db.batch([
      db
        .prepare(
          `INSERT INTO sessions
        SELECT ?,s.member,? FROM pairing p JOIN sessions s ON p.session=s.id
        WHERE p.secret=? AND p.expires>? AND s.expires>?`,
        )
        .bind(await hash(session), now + duration * 1000, digest, now, now),
      db.prepare('DELETE FROM pairing WHERE secret=?').bind(digest),
    ])
    return created.meta.changes ? json(true, 200, cookie('ours', session, duration)) : denied()
  }
  if (pathname === '/auth/device') {
    if (!member) return denied()
    const code = token()
    await db.batch([
      db.prepare('DELETE FROM device_links WHERE expires<?').bind(now),
      db
        .prepare('INSERT OR REPLACE INTO device_links VALUES (?,?,?)')
        .bind(await hash(code), await hash(getCookie(request, 'ours')), now + 300000),
    ])
    return json('device-' + code)
  }
  if (pathname === '/auth/join') {
    const { code } = await request.json()
    if (!code) return denied()
    if (typeof code !== 'string') return denied()
    if (code.startsWith('device-')) {
      const digest = await hash(code.slice(7))
      const session = token()
      const [created] = await db.batch([
        db
          .prepare(
            `INSERT INTO sessions
          SELECT ?,s.member,? FROM device_links d JOIN sessions s ON d.session=s.id
          WHERE d.code=? AND d.expires>? AND s.expires>?`,
          )
          .bind(await hash(session), now + duration * 1000, digest, now, now),
        db.prepare('DELETE FROM device_links WHERE code=?').bind(digest),
      ])
      return created.meta.changes ? json(true, 200, cookie('ours', session, duration)) : denied()
    }
    const user = await db
      .prepare(
        "UPDATE members SET invite=NULL,expires=NULL,name=COALESCE(name,CASE WHEN id=1 THEN 'Owner' ELSE 'Roommate' END) WHERE invite=? AND expires>? RETURNING id",
      )
      .bind(await hash(code), now)
      .first()
    if (!user) return denied()
    return signIn(db, user.id, now)
  }
  if (pathname === '/auth/logout') {
    await db
      .prepare('DELETE FROM sessions WHERE id=?')
      .bind(await hash(getCookie(request, 'ours')))
      .run()
    return json(true, 200, cookie('ours', '', 0))
  }
  if (pathname === '/auth/invite') {
    if (member !== 1) return denied()
    const code = token()
    const result = await db
      .prepare('UPDATE members SET invite=?,expires=? WHERE id=2 AND name IS NULL')
      .bind(await hash(code), now + 86400000)
      .run()
    return result.meta.changes ? json(code) : json(null, 409)
  }
  if (pathname === '/auth/options') {
    const { register, name } = await request.json()
    if (register && (!member || typeof name !== 'string' || !name.trim() || name.length > 32)) return denied()
    const session = register ? await hash(getCookie(request, 'ours')) : null
    const options = register
      ? await generateRegistrationOptions({
          rpID,
          rpName: 'Ours',
          userName: name.trim(),
          authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
        })
      : await generateAuthenticationOptions({ rpID, userVerification: 'required' })
    const id = token()
    await db.batch([
      db.prepare('DELETE FROM challenges WHERE expires<?').bind(now),
      db
        .prepare('INSERT INTO challenges VALUES (?,?,?,?,?)')
        .bind(id, options.challenge, session, register ? name.trim() : null, now + 300000),
    ])
    return json(options, 200, cookie('challenge', id, 300))
  }
  if (pathname !== '/auth/verify') return denied()
  const pending = await db
    .prepare('DELETE FROM challenges WHERE id=? AND expires>? RETURNING *')
    .bind(getCookie(request, 'challenge'), now)
    .first()
  if (!pending) return denied()
  const response = await request.json()
  const expected = {
    response,
    expectedChallenge: pending.challenge,
    expectedOrigin: origin,
    expectedRPID: rpID,
    requireUserVerification: true,
  }
  let user
  if (pending.session) {
    if (!member || pending.session !== (await hash(getCookie(request, 'ours')))) return denied()
    const verification = await verifyRegistrationResponse(expected).catch(() => null)
    if (!verification?.verified) return denied()
    const { id, publicKey, counter } = verification.registrationInfo.credential
    user = await db
      .prepare(
        'UPDATE members SET name=?,credential_id=?,public_key=?,counter=? WHERE id=? AND credential_id IS NULL RETURNING id',
      )
      .bind(pending.name, id, btoa(String.fromCharCode(...publicKey)), counter, member)
      .first()
    return user ? json(true) : denied()
  } else {
    user = await db.prepare('SELECT * FROM members WHERE credential_id=?').bind(response.id).first()
    if (!user) return denied()
    const credential = {
      id: user.credential_id,
      publicKey: Uint8Array.from(atob(user.public_key), (c) => c.charCodeAt(0)),
      counter: user.counter,
    }
    const result = await verifyAuthenticationResponse({ ...expected, credential }).catch(() => null)
    if (!result?.verified) return denied()
    await db
      .prepare('UPDATE members SET counter=? WHERE credential_id=?')
      .bind(result.authenticationInfo.newCounter, response.id)
      .run()
  }
  return signIn(db, user.id, now, response.id)
}
async function signIn(db, member, now, credentialId = null) {
  const session = token()
  await db.batch([
    db.prepare('DELETE FROM sessions WHERE expires<?').bind(now),
    db
      .prepare('INSERT INTO sessions SELECT ?,id,? FROM members WHERE id=? AND credential_id IS ?')
      .bind(await hash(session), now + duration * 1000, member, credentialId),
  ])
  return json(true, 200, cookie('ours', session, duration))
}
