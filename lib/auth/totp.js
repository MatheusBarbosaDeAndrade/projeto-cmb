import crypto from "node:crypto";

// TOTP (RFC 6238) — compatível com Google Authenticator, Authy, 1Password etc.
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function gerarSegredo() {
  const bytes = crypto.randomBytes(20);
  let bits = "";
  for (const b of bytes) bits += b.toString(2).padStart(8, "0");
  let out = "";
  for (let i = 0; i + 5 <= bits.length; i += 5)
    out += B32[parseInt(bits.slice(i, i + 5), 2)];
  return out;
}

function base32Decode(s) {
  let bits = "";
  for (const c of s.replace(/=+$/, "").toUpperCase()) {
    const v = B32.indexOf(c);
    if (v < 0) continue;
    bits += v.toString(2).padStart(5, "0");
  }
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8)
    bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

export function codigoTotp(segredo, tempo = Date.now(), passo = 30) {
  const contador = Math.floor(tempo / 1000 / passo);
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(contador));
  const hmac = crypto
    .createHmac("sha1", base32Decode(segredo))
    .update(buf)
    .digest();
  const off = hmac[hmac.length - 1] & 0xf;
  const num = (hmac.readUInt32BE(off) & 0x7fffffff) % 1_000_000;
  return String(num).padStart(6, "0");
}

// Aceita uma janela de ±1 passo (relógio do celular levemente fora).
export function conferirTotp(segredo, codigo, tempo = Date.now()) {
  const c = String(codigo ?? "").replace(/\D/g, "");
  if (c.length !== 6 || !segredo) return false;
  return [-1, 0, 1].some((d) => codigoTotp(segredo, tempo + d * 30_000) === c);
}

export function uriOtpauth(segredo, email) {
  const rotulo = encodeURIComponent(`Base Territorial:${email}`);
  return `otpauth://totp/${rotulo}?secret=${segredo}&issuer=Base%20Territorial`;
}
