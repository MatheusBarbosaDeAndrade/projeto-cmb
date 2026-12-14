import database from "infra/database.js";
import { rota, ErroHttp, inteiro } from "lib/api.js";
import { resolverFila } from "lib/importacao/migracao.js";
import { atualizarViewsDepois } from "lib/views.js";

// Fila de correção: "Aceitar e virar apelido" ou "Escolher bairro".
export default rota({
  POST: {
    capacidade: "editarListas",
    fn: async (req, res, { usuario }) => {
      const { texto_normal, virar_apelido } = req.body || {};
      const bairro_id = inteiro(req.body?.bairro_id);
      if (!texto_normal || !bairro_id)
        throw new ErroHttp(400, "Informe o texto e o bairro");
      const r = await resolverFila(database, {
        texto_normal,
        bairro_id,
        virar_apelido: Boolean(virar_apelido),
        usuario,
      });
      await atualizarViewsDepois(database);
      return r;
    },
  },
});
