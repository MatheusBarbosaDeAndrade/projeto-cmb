import { mascararEmail, hashCodigo } from "lib/auth/codigo-email.js";

test("mascararEmail mostra só o começo do nome e o domínio", () => {
  expect(mascararEmail("maria.silva@gmail.com")).toBe("ma***@gmail.com");
  expect(mascararEmail("ab@exemplo.org")).toBe("a***@exemplo.org");
  expect(mascararEmail("a@exemplo.org")).toBe("***@exemplo.org");
  expect(mascararEmail("sem-arroba")).toBe("***");
});

test("hashCodigo depende do usuário (mesmo código, hashes diferentes)", () => {
  expect(hashCodigo(1, "123456")).toMatch(/^[0-9a-f]{64}$/);
  expect(hashCodigo(1, "123456")).toBe(hashCodigo(1, "123456"));
  expect(hashCodigo(1, "123456")).not.toBe(hashCodigo(2, "123456"));
});
