// Vínculo pessoa -> Guerreiro pelo território da equipe (equipe.bairros_ids).
// Só preenche quem ainda não tem Guerreiro: escolha manual na tela prevalece.
export async function vincularPorTerritorio(db) {
  const { rowCount } = await db.query(
    `UPDATE pessoa p SET guerreiro_id = e.guerreiro_id
       FROM equipe e
      WHERE p.guerreiro_id IS NULL AND e.guerreiro_id IS NOT NULL AND p.bairro_id = ANY(e.bairros_ids)`,
  );
  return rowCount;
}
