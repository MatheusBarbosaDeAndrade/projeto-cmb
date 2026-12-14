// Cenários de erro e segurança:
//  400 — dados faltando ou inválidos (e nada é gravado);
//  401 — rota privada sem sessão, com sessão inválida, expirada, sem o
//        segundo fator ou de usuário desativado;
//  403 — papel sem a capacidade exigida (inclusive tentar se promover);
//  404 — registro de outra equipe/usuário: a API responde como se não
//        existisse (não revela que o id existe), em vez de 403.
// Requer o app rodando (npm run dev) e o seed (npm run seed).
import crypto from "node:crypto";
import database from "infra/database.js";
import {
  entrar,
  obter,
  enviar,
  encerrar,
  emailDeTeste,
  removerUsuariosDeTeste,
  URL_BASE,
} from "tests/orquestrador.js";

let coord, assessor, guerreiro, formiguinha;

async function idDoUsuario(email) {
  const { rows } = await database.query(
    "SELECT id FROM usuario WHERE email = $1",
    [email],
  );
  return rows[0].id;
}

// Sessão gravada direto no banco, para os casos que o login não produz.
async function sessaoDireta(usuarioId, { mfaOk = true, horas = 1 } = {}) {
  const token = crypto.randomBytes(32).toString("base64url");
  const hash = crypto.createHash("sha256").update(token).digest("hex");
  await database.query(
    `INSERT INTO sessao (token_hash, usuario_id, mfa_ok, expira_em)
     VALUES ($1, $2, $3, now() + make_interval(hours => $4))`,
    [hash, usuarioId, mfaOk, horas],
  );
  return `bt_sessao=${token}`;
}

async function contar(sql, params = []) {
  const { rows } = await database.query(
    `SELECT count(*)::int AS n FROM ${sql}`,
    params,
  );
  return rows[0].n;
}

beforeAll(async () => {
  [coord, assessor, guerreiro, formiguinha] = await Promise.all([
    entrar("coordenacao@exemplo.org"),
    entrar("ana@exemplo.org"),
    entrar("joao@exemplo.org"), // guerreiro da Equipe Jurunas
    entrar("f07@exemplo.org"), // formiguinha da Equipe Jurunas
  ]);
});

// Demandas de teste ficam no banco de homologação (o histórico de demanda não
// pode ser apagado), como em demandas.test.js.
const PREFIXO_DEMANDA = "[teste] campo faltando";

afterAll(async () => {
  await removerUsuariosDeTeste("seguranca");
  await encerrar();
});

describe("400: dados faltando não são aceitos nem gravados", () => {
  const usuarioValido = () => ({
    tipo: "usuario",
    nome: "Usuário Teste",
    email: emailDeTeste("seguranca"),
    senha: "senha-de-teste",
    papel: "assessor",
  });

  test.each(["nome", "email", "senha", "papel"])(
    "POST /usuarios sem %s",
    async (campo) => {
      const corpo = usuarioValido();
      delete corpo[campo];
      const r = await enviar("/api/v1/usuarios", coord, corpo);
      expect(r.status).toBe(400);
      expect((await r.json()).erro).toMatch(/Preencha/);
      if (corpo.email)
        expect(await contar("usuario WHERE email = $1", [corpo.email])).toBe(0);
    },
  );

  test.each([
    ["papel inexistente", { papel: "administrador" }, /papel/],
    ["senha curta", { senha: "1234567" }, /8 caracteres/],
    ["tipo desconhecido", { tipo: "outro" }, /Tipo desconhecido/],
  ])("POST /usuarios com %s", async (_, alteracao, mensagem) => {
    const corpo = { ...usuarioValido(), ...alteracao };
    const r = await enviar("/api/v1/usuarios", coord, corpo);
    expect(r.status).toBe(400);
    expect((await r.json()).erro).toMatch(mensagem);
    expect(await contar("usuario WHERE email = $1", [corpo.email])).toBe(0);
  });

  test("POST /usuarios sem corpo", async () => {
    const r = await fetch(`${URL_BASE}/api/v1/usuarios`, {
      method: "POST",
      headers: { Cookie: coord },
    });
    expect(r.status).toBe(400);
  });

  describe("POST /demandas", () => {
    let base;
    beforeAll(async () => {
      const listas = await (await obter("/api/v1/listas", coord)).json();
      const pessoas = await (
        await obter("/api/v1/pessoas?limite=1", coord)
      ).json();
      base = {
        pessoa_id: pessoas.resultados[0].id,
        titulo: `${PREFIXO_DEMANDA} ${Date.now()}`,
        categoria_id: listas.categorias[0].id,
        bairro_id: listas.bairros[0].id,
        prazo: new Date(Date.now() + 15 * 86400000).toISOString().slice(0, 10),
        canal_entrada: "gabinete",
      };
    });

    test.each(["pessoa_id", "titulo", "categoria_id", "bairro_id", "prazo"])(
      "sem %s",
      async (campo) => {
        const corpo = { ...base };
        delete corpo[campo];
        const r = await enviar("/api/v1/demandas", coord, corpo);
        expect(r.status).toBe(400);
        expect(await contar("demanda WHERE titulo = $1", [base.titulo])).toBe(
          0,
        );
      },
    );

    // canal_entrada não é obrigatório: a rota preenche conforme o papel.
    test("sem canal_entrada, a coordenação grava 'gabinete'", async () => {
      const corpo = { ...base, titulo: `${base.titulo} canal padrão` };
      delete corpo.canal_entrada;
      const r = await enviar("/api/v1/demandas", coord, corpo);
      expect(r.status).toBe(200);
      const { id } = await r.json();
      const { rows } = await database.query(
        "SELECT canal_entrada FROM demanda WHERE id = $1",
        [id],
      );
      expect(rows[0].canal_entrada).toBe("gabinete");
    });
  });

  test("POST /pessoas sem bairro", async () => {
    const nome = `Pessoa Teste ${Date.now()}`;
    const r = await enviar("/api/v1/pessoas", coord, { nome });
    expect(r.status).toBe(400);
    expect((await r.json()).erro).toMatch(/bairro/);
    expect(await contar("pessoa WHERE nome = $1", [nome])).toBe(0);
  });
});

describe("401: rota privada sem sessão válida", () => {
  const ROTAS = [
    ["GET", "/api/v1/me"],
    ["GET", "/api/v1/pessoas"],
    ["GET", "/api/v1/pessoas/1"],
    ["POST", "/api/v1/pessoas"],
    ["GET", "/api/v1/demandas"],
    ["POST", "/api/v1/demandas"],
    ["GET", "/api/v1/usuarios"],
    ["POST", "/api/v1/usuarios"],
    ["PUT", "/api/v1/usuarios"],
    ["GET", "/api/v1/mapa/bairros"],
    ["GET", "/api/v1/importacao"],
    ["GET", "/api/v1/pessoas/exportar"],
  ];

  test.each(ROTAS)("%s %s sem cookie", async (metodo, rota) => {
    const r = await fetch(`${URL_BASE}${rota}`, {
      method: metodo,
      headers: { "Content-Type": "application/json" },
      body: metodo === "GET" ? undefined : "{}",
    });
    expect(r.status).toBe(401);
    expect(await r.json()).toEqual({ erro: "Não autenticado" });
  });

  test("POST sem cookie não grava nada", async () => {
    const email = emailDeTeste("seguranca");
    const r = await fetch(`${URL_BASE}/api/v1/usuarios`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tipo: "usuario",
        nome: "Sem sessão",
        email,
        senha: "senha-de-teste",
        papel: "coordenacao",
      }),
    });
    expect(r.status).toBe(401);
    expect(await contar("usuario WHERE email = $1", [email])).toBe(0);
  });

  test("token inventado", async () => {
    const r = await obter(
      "/api/v1/me",
      `bt_sessao=${crypto.randomBytes(32).toString("base64url")}`,
    );
    expect(r.status).toBe(401);
  });

  test("só a senha, sem o segundo fator", async () => {
    const id = await idDoUsuario("ana@exemplo.org");
    const cookie = await sessaoDireta(id, { mfaOk: false });
    expect((await obter("/api/v1/me", cookie)).status).toBe(401);
  });

  test("sessão expirada", async () => {
    const id = await idDoUsuario("ana@exemplo.org");
    const cookie = await sessaoDireta(id, { horas: -1 });
    expect((await obter("/api/v1/me", cookie)).status).toBe(401);
  });

  test("usuário desativado perde o acesso na hora", async () => {
    const email = emailDeTeste("seguranca");
    const criado = await enviar("/api/v1/usuarios", coord, {
      tipo: "usuario",
      nome: "Usuário a desativar",
      email,
      senha: "senha-de-teste",
      papel: "assessor",
    });
    const { id } = await criado.json();
    const cookie = await sessaoDireta(id);
    expect((await obter("/api/v1/me", cookie)).status).toBe(200);

    await database.query("UPDATE usuario SET ativo = false WHERE id = $1", [
      id,
    ]);
    expect((await obter("/api/v1/me", cookie)).status).toBe(401);
  });
});

describe("401: jobs do cron exigem o CRON_SECRET", () => {
  test.each(["alertas", "kobo-reconciliar"])(
    "GET /api/v1/cron/%s sem o segredo, com cookie ou com segredo errado",
    async (tarefa) => {
      const rota = `${URL_BASE}/api/v1/cron/${tarefa}`;
      const tentativas = [
        {},
        { cookie: coord },
        { authorization: "Bearer segredo-errado" },
      ];
      for (const headers of tentativas) {
        const r = await fetch(rota, { headers });
        expect(r.status).toBe(401);
      }
    },
  );
});

describe("403: papel sem a capacidade exigida", () => {
  test.each([
    ["formiguinha", "/api/v1/demandas"],
    ["formiguinha", "/api/v1/alertas"],
    ["formiguinha", "/api/v1/mapa/bairros"],
    ["formiguinha", "/api/v1/usuarios"],
    ["guerreiro", "/api/v1/usuarios"],
    ["guerreiro", "/api/v1/importacao"],
    ["guerreiro", "/api/v1/pessoas/exportar"],
    ["assessor", "/api/v1/usuarios"],
    ["assessor", "/api/v1/importacao"],
  ])("%s: GET %s", async (papel, rota) => {
    const cookie = { formiguinha, guerreiro, assessor }[papel];
    const r = await obter(rota, cookie);
    expect(r.status).toBe(403);
    expect(await r.json()).toEqual({
      erro: "Seu perfil não tem acesso a esta ação",
    });
  });

  test("guerreiro não cria usuário", async () => {
    const email = emailDeTeste("seguranca");
    const r = await enviar("/api/v1/usuarios", guerreiro, {
      tipo: "usuario",
      nome: "Criado pelo guerreiro",
      email,
      senha: "senha-de-teste",
      papel: "coordenacao",
    });
    expect(r.status).toBe(403);
    expect(await contar("usuario WHERE email = $1", [email])).toBe(0);
  });

  test("assessor não se promove a coordenação", async () => {
    const id = await idDoUsuario("ana@exemplo.org");
    const r = await enviar(
      "/api/v1/usuarios",
      assessor,
      { tipo: "usuario", id, papel: "coordenacao" },
      "PUT",
    );
    expect(r.status).toBe(403);
    const { rows } = await database.query(
      "SELECT papel FROM usuario WHERE id = $1",
      [id],
    );
    expect(rows[0].papel).toBe("assessor");
  });

  test("formiguinha não edita cadastro", async () => {
    const r = await enviar("/api/v1/pessoas/1", formiguinha, {}, "PUT");
    expect(r.status).toBe(403);
  });
});

describe("dados de outra equipe ou de outro usuário", () => {
  // Pessoa cadastrada só por formiguinhas de outra equipe (Guamá), fora do
  // alcance do guerreiro e da formiguinha da Equipe Jurunas.
  let deOutraEquipe;
  let daPropriaFormiguinha;

  beforeAll(async () => {
    const { rows: outra } = await database.query(
      `SELECT p.id, p.nome FROM pessoa p
        WHERE EXISTS (SELECT 1 FROM cadastro c JOIN usuario u ON u.id = c.cadastrado_por
                       WHERE c.pessoa_id = p.id AND u.email = 'f12@exemplo.org')
          AND NOT EXISTS (SELECT 1 FROM cadastro c JOIN usuario u ON u.id = c.cadastrado_por
                           JOIN equipe e ON e.id = u.equipe_id
                           WHERE c.pessoa_id = p.id AND e.nome = 'Equipe Jurunas')
          AND p.guerreiro_id IS DISTINCT FROM (SELECT id FROM usuario WHERE email = 'joao@exemplo.org')
        ORDER BY p.id LIMIT 1`,
    );
    const { rows: propria } = await database.query(
      `SELECT c.pessoa_id AS id FROM cadastro c JOIN usuario u ON u.id = c.cadastrado_por
        WHERE u.email = 'f07@exemplo.org' ORDER BY c.pessoa_id LIMIT 1`,
    );
    deOutraEquipe = outra[0];
    daPropriaFormiguinha = propria[0].id;
  });

  test("o seed tem os cadastros usados aqui", () => {
    expect(deOutraEquipe).toBeDefined();
    expect(daPropriaFormiguinha).toBeDefined();
  });

  test("coordenação vê a pessoa de qualquer equipe", async () => {
    const r = await obter(`/api/v1/pessoas/${deOutraEquipe.id}`, coord);
    expect(r.status).toBe(200);
  });

  test("formiguinha vê o próprio cadastro", async () => {
    const r = await obter(
      `/api/v1/pessoas/${daPropriaFormiguinha}`,
      formiguinha,
    );
    expect(r.status).toBe(200);
  });

  test.each(["guerreiro", "formiguinha"])(
    "%s de outra equipe recebe 404, sem os dados",
    async (papel) => {
      const cookie = { guerreiro, formiguinha }[papel];
      const r = await obter(`/api/v1/pessoas/${deOutraEquipe.id}`, cookie);
      expect(r.status).toBe(404);
      const corpo = await r.json();
      expect(corpo).toEqual({
        erro: "Cadastro não encontrado ou fora do seu alcance",
      });
      expect(JSON.stringify(corpo)).not.toContain(deOutraEquipe.nome);
    },
  );

  test("guerreiro não edita pessoa de outra equipe", async () => {
    const r = await enviar(
      `/api/v1/pessoas/${deOutraEquipe.id}`,
      guerreiro,
      { nome: "Alterado por outra equipe" },
      "PUT",
    );
    expect(r.status).toBe(404);
    const { rows } = await database.query(
      "SELECT nome FROM pessoa WHERE id = $1",
      [deOutraEquipe.id],
    );
    expect(rows[0].nome).toBe(deOutraEquipe.nome);
  });

  test("listagem da formiguinha só traz os próprios cadastros", async () => {
    const corpo = await (
      await obter("/api/v1/pessoas?limite=500", formiguinha)
    ).json();
    const ids = corpo.resultados.map((p) => p.id);
    expect(ids).toContain(daPropriaFormiguinha);
    expect(ids).not.toContain(deOutraEquipe.id);
    const fora = await contar(
      `pessoa p WHERE p.id = ANY($1::int[]) AND NOT EXISTS (
         SELECT 1 FROM cadastro c JOIN usuario u ON u.id = c.cadastrado_por
          WHERE c.pessoa_id = p.id AND u.email = 'f07@exemplo.org')`,
      [ids],
    );
    expect(fora).toBe(0);
  });
});
