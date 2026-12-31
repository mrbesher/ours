import { randomBytes, createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import QRCode from 'qrcode'

const member = { owner: 1, roommate: 2 }[process.argv[2]]
if (![1, 2].includes(member)) throw Error('Use owner or roommate')
const local = process.argv.includes('--local')
const code = randomBytes(32).toString('base64url')
const digest = createHash('sha256').update(code).digest('hex')
const origin = new URL(local ? 'http://localhost:8898' : process.env.OURS_URL)
if (!local && origin.protocol !== 'https:') throw Error('Set OURS_URL to the HTTPS deployment URL')
const url = origin.origin + '/#' + code
const qr = await QRCode.toDataURL(url, { width: 480 })
const sql = `UPDATE members SET credential_id=NULL,public_key=NULL,counter=0,invite='${digest}',expires=${Date.now() + 86400000} WHERE id=${member};
DELETE FROM passwords WHERE member=${member};
DELETE FROM sessions WHERE member=${member};`
execFileSync(
  'wrangler',
  ['d1', 'execute', 'DB', local ? '--local' : '--remote', '--command', sql],
  { stdio: 'inherit' },
)
mkdirSync('.data', { recursive: true })
const file = '.data/' + (local ? 'local-' : '') + (member === 1 ? 'invite' : 'roommate') + '.html'
writeFileSync(
  file,
  `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Join Ours</title>
<style>body{background:#faf9f4;text-align:center;color:#11563e;font:17px system-ui;margin:12vh auto;width:min(90%,420px)}img{width:min(100%,320px);border-radius:24px}a{display:block;color:white;text-decoration:none;background:#11563e;border-radius:20px;margin:20px auto;padding:16px;max-width:288px}button{font:inherit;color:#11563e;background:none;border:0;cursor:pointer;text-decoration:underline}</style>
<h1>Join Ours</h1><p>Scan with your phone</p><img src="${qr}" alt="One-time invitation QR"><a href="${url}">Open Ours</a><button type="button" onclick="navigator.clipboard.writeText(document.querySelector('a').href).then(()=>this.textContent='Copied')">Copy private link</button>
<p>${member === 1 ? 'Owner' : 'Roommate'} · One use · 24 hours</p>`,
  { mode: 0o600 },
)
writeFileSync(file.replace('.html', '.png'), Buffer.from(qr.split(',')[1], 'base64'), { mode: 0o600 })
console.log('Open ' + file)
