// Keys typed on the board are stored sealed (AES-256-GCM). Each use has its own key, all made from BOARD_KEY.
const crypto = require('crypto'), sha = s => crypto.createHash('sha256').update(s).digest(), hex = s => sha(s).toString('hex');
module.exports = { sha, hex, vault(use) {
  const key = () => sha(use + '|' + process.env.BOARD_KEY);
  return { sign: t => crypto.createHmac('sha256', key()).update(t).digest('hex'),
    seal(t) { const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key(), iv), b = Buffer.concat([c.update(t, 'utf8'), c.final()]); return Buffer.concat([iv, c.getAuthTag(), b]).toString('base64'); },
    open(s) { const b = Buffer.from(s, 'base64'), d = crypto.createDecipheriv('aes-256-gcm', key(), b.subarray(0, 12)); d.setAuthTag(b.subarray(12, 28)); return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'); } };
} };
