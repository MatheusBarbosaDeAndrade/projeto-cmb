import crypto from "node:crypto";

export function hashSenha(senha) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(senha, salt, 64);
  return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;
}

export function conferirSenha(senha, armazenado) {
  const [alg, saltHex, hashHex] = String(armazenado).split("$");
  if (alg !== "scrypt" || !saltHex || !hashHex) return false;
  const esperado = Buffer.from(hashHex, "hex");
  const hash = crypto.scryptSync(
    String(senha),
    Buffer.from(saltHex, "hex"),
    esperado.length,
  );
  return crypto.timingSafeEqual(hash, esperado);
}
