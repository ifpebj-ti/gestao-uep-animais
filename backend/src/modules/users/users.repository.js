import { TETO_SEM_PAGINA } from "../../utils/paginacao.js";
import { query } from "../../config/db.js";
import { ROLES } from "../../config/roles.js";

/* sem_senha: conta que ainda não fez o primeiro acesso (sem senha e sem
   Google vinculado); a tela de equipe usa para oferecer "reenviar convite". */
const PUBLIC_COLUMNS = `id, nome, email, role, ativo, uep_id, professor_id, created_at, updated_at,
  (password_hash IS NULL AND google_id IS NULL) AS sem_senha, pedido_status, pedido_em`;

const BASE_SELECT = `
  SELECT ${PUBLIC_COLUMNS}
  FROM users
`;

/* Listagem: as mesmas colunas, mais o nome do Professor responsável e o da
   UEP, para quem gerencia ver de onde é cada pessoa sem outra consulta. */
const LIST_SELECT = `
  SELECT u.id, u.nome, u.email, u.role, u.ativo, u.uep_id, u.professor_id, u.created_at, u.updated_at,
         (u.password_hash IS NULL AND u.google_id IS NULL) AS sem_senha, u.pedido_status, u.pedido_em,
         p.nome AS professor_nome, ue.nome AS uep_nome
  FROM users u
  LEFT JOIN users p ON p.id = u.professor_id
  LEFT JOIN ueps ue ON ue.id = u.uep_id
`;

/* Anexa, em cada linha de Professor, a lista de UEPs que ele tem acesso
   (tabela professor_ueps — ver migration 007). Não Professor não recebe
   o campo "ueps" (não faz sentido pra Aluno/Técnico/Estagiário, que já
   têm uep_id direto na própria linha, nem pra ADMIN). */
async function anexarUepsDosProfessores(rows) {
  const professorIds = rows.filter((r) => r.role === ROLES.PROFESSOR).map((r) => r.id);
  if (professorIds.length === 0) return rows;

  const { rows: uepRows } = await query(
    `SELECT pu.professor_id, ue.id, ue.nome, ue.tipo
     FROM professor_ueps pu
     JOIN ueps ue ON ue.id = pu.uep_id AND ue.excluida_em IS NULL
     WHERE pu.professor_id = ANY($1::int[])
     ORDER BY ue.nome`,
    [professorIds]
  );

  const porProfessor = {};
  uepRows.forEach((r) => {
    const lista = porProfessor[r.professor_id] || (porProfessor[r.professor_id] = []);
    lista.push({ id: r.id, nome: r.nome, tipo: r.tipo });
  });

  rows.forEach((r) => {
    if (r.role === ROLES.PROFESSOR) r.ueps = porProfessor[r.id] || [];
  });
  return rows;
}

export const usersRepository = {
  /* roles: lista de papéis permitidos (vem já escopada do users.policy.js —
     lista vazia devolve nenhum usuário, nunca "todos"). */
  async findAll({ roles, ativo, professorId, semVinculo } = {}) {
    const conditions = [];
    const params = [];

    if (roles !== undefined) {
      params.push(roles);
      conditions.push(`u.role = ANY($${params.length}::user_role[])`);
    }
    if (ativo !== undefined) {
      params.push(ativo);
      conditions.push(`u.ativo = $${params.length}`);
    }
    if (professorId !== undefined) {
      params.push(professorId);
      conditions.push(`u.professor_id = $${params.length}`);
    }
    if (semVinculo) {
      conditions.push("u.professor_id IS NULL");
    }

    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const { rows } = await query(`${LIST_SELECT} ${where} ORDER BY u.nome LIMIT ${TETO_SEM_PAGINA}`, params);
    return anexarUepsDosProfessores(rows);
  },

  async findById(id) {
    const { rows } = await query(`${BASE_SELECT} WHERE id = $1`, [id]);
    if (!rows[0]) return null;
    const [comUeps] = await anexarUepsDosProfessores(rows);
    return comUeps;
  },

  /* Dados mínimos para o middleware de autenticação conferir, a cada
     requisição, se a conta do token ainda existe e está ativa. */
  async findAuthById(id) {
    const { rows } = await query(
      `SELECT id, email, role, ativo, uep_id, sessao_versao FROM users WHERE id = $1`,
      [id]
    );
    return rows[0] ?? null;
  },

  /* Com hash e versão de sessão: só para conferir senha (nunca vai para a resposta). */
  async findCredenciaisById(id) {
    const { rows } = await query(
      `SELECT id, nome, email, password_hash, role, ativo, sessao_versao FROM users WHERE id = $1`,
      [id]
    );
    return rows[0] ?? null;
  },

  async findByEmail(email) {
    const { rows } = await query(
      `SELECT id, nome, email, password_hash, google_id, role, ativo, uep_id, professor_id, sessao_versao,
              pedido_status, criar_senha
       FROM users WHERE email = $1`,
      [email]
    );
    return rows[0] ?? null;
  },

  async create({ nome, email, passwordHash, role, ativo = true, uepId = null, professorId = null }) {
    const { rows } = await query(
      `INSERT INTO users (nome, email, password_hash, role, ativo, uep_id, professor_id, senha_de_terceiro)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING ${PUBLIC_COLUMNS}`,
      // sem senha (convite), não há senha de terceiro para descartar
      [nome, email, passwordHash, role, ativo, uepId, professorId, passwordHash !== null]
    );
    return rows[0];
  },

  /* Cria uma conta a partir do primeiro login com Google — sem senha
     (password_hash fica NULL; ver migration 005_google_auth.sql, que
     torna essa coluna opcional). "ativo" já vem decidido pelo
     auth.service.js. */
  async createGoogleUser({ nome, email, googleId, role, ativo }) {
    const { rows } = await query(
      `INSERT INTO users (nome, email, password_hash, google_id, role, ativo)
       VALUES ($1, $2, NULL, $3, $4, $5)
       RETURNING ${PUBLIC_COLUMNS}, google_id, sessao_versao`,
      [nome, email, googleId, role, ativo]
    );
    return rows[0];
  },

  /* Associa um google_id a uma conta já existente (criada por e-mail/senha
     ou por concessão de acesso) que ainda não tinha logado com Google.
     Se a senha foi escolhida por outra pessoa (senha_de_terceiro), ela é
     descartada e as sessões abertas caem: quem cadastrou a conta com o
     e-mail do titular deixa de conseguir entrar nela. Só vincula se a conta
     ainda não tinha Google; devolve null quando outra requisição já vinculou. */
  async linkGoogleId(id, googleId) {
    const { rows } = await query(
      `UPDATE users
       SET google_id = $2,
           password_hash = CASE WHEN senha_de_terceiro THEN NULL ELSE password_hash END,
           sessao_versao = CASE WHEN senha_de_terceiro THEN sessao_versao + 1 ELSE sessao_versao END,
           senha_de_terceiro = false,
           updated_at = now()
       WHERE id = $1 AND google_id IS NULL
       RETURNING sessao_versao`,
      [id, googleId]
    );
    return rows[0] ?? null;
  },

  /* Atualiza só nome/role/ativo. UEP não entra mais aqui: pra Professor é
     professor_ueps (setProfessorUeps abaixo); pra equipe é decidida na
     criação e só muda via clearEquipeUepsForaDoEscopo. */
  async update(id, { nome, role, ativo }) {
    const { rows } = await query(
      `UPDATE users
       SET nome = COALESCE($2, nome),
           role = COALESCE($3, role),
           ativo = COALESCE($4, ativo),
           updated_at = now()
       WHERE id = $1
       RETURNING ${PUBLIC_COLUMNS}`,
      [id, nome ?? null, role ?? null, ativo ?? null]
    );
    return rows[0] ?? null;
  },

  /* Pedido de acesso de estudante: cria a conta inativa ou, depois de um
     pedido recusado, reaproveita a mesma (contas não são apagadas). */
  async salvarPedido({ email, nome, googleId, professorId, uepId }) {
    const { rows } = await query(
      `INSERT INTO users (nome, email, password_hash, google_id, role, ativo, professor_id, uep_id, pedido_status, pedido_em)
       VALUES ($1, $2, NULL, $3, 'ALUNO', false, $4, $5, 'PENDENTE', now())
       ON CONFLICT (email) DO UPDATE
         SET professor_id = EXCLUDED.professor_id, uep_id = EXCLUDED.uep_id,
             pedido_status = 'PENDENTE', pedido_em = now(), updated_at = now(),
             google_id = COALESCE(users.google_id, EXCLUDED.google_id)
         WHERE users.pedido_status = 'RECUSADO' AND NOT users.ativo
       RETURNING ${PUBLIC_COLUMNS}`,
      [nome, email, googleId, professorId, uepId]
    );
    return rows[0] ?? null;
  },

  /* UEPs (não excluídas) e os Professores ativos de cada uma, para a tela do pedido. */
  async opcoesDePedido() {
    const { rows } = await query(
      `SELECT ue.id AS uep_id, ue.nome AS uep_nome, p.id AS professor_id, p.nome AS professor_nome
       FROM ueps ue
       JOIN professor_ueps pu ON pu.uep_id = ue.id
       JOIN users p ON p.id = pu.professor_id AND p.role = 'PROFESSOR' AND p.ativo
       WHERE ue.excluida_em IS NULL
       ORDER BY ue.nome, p.nome`
    );
    return rows;
  },

  /* Aprova: ativa, tira o pedido e marca criar_senha quando a conta não tem senha. */
  async aprovar(id, { role }) {
    const { rows } = await query(
      `UPDATE users
       SET ativo = true, role = COALESCE($2, role), pedido_status = NULL,
           criar_senha = (password_hash IS NULL), updated_at = now()
       WHERE id = $1
       RETURNING ${PUBLIC_COLUMNS}`,
      [id, role ?? null]
    );
    return rows[0] ?? null;
  },

  /* Recusa o pedido: a conta fica inativa, sem equipe, e a pessoa pode pedir de novo. */
  async recusarPedido(id) {
    const { rows } = await query(
      `UPDATE users
       SET pedido_status = 'RECUSADO', professor_id = NULL, uep_id = NULL, ativo = false, updated_at = now()
       WHERE id = $1 AND pedido_status = 'PENDENTE'
       RETURNING ${PUBLIC_COLUMNS}`,
      [id]
    );
    return rows[0] ?? null;
  },

  /* Muda a equipe (Professor responsável) e a UEP de um integrante. */
  async updateVinculo(id, { professorId, uepId }) {
    const { rows } = await query(
      `UPDATE users SET professor_id = $2, uep_id = $3, updated_at = now()
       WHERE id = $1
       RETURNING ${PUBLIC_COLUMNS}`,
      [id, professorId, uepId]
    );
    return rows[0] ?? null;
  },

  /* Lista de UEPs que um Professor tem acesso (professor_ueps + join). */
  async findProfessorUeps(professorId) {
    const { rows } = await query(
      `SELECT ue.id, ue.nome, ue.tipo, ue.descricao
       FROM professor_ueps pu
       JOIN ueps ue ON ue.id = pu.uep_id AND ue.excluida_em IS NULL
       WHERE pu.professor_id = $1
       ORDER BY ue.nome`,
      [professorId]
    );
    return rows;
  },

  /* Substitui por completo o conjunto de UEPs de um Professor (é assim que
     a Diretoria "marca/desmarca" UEPs em Controle de Acesso — sempre manda
     a lista final, não um delta). */
  async setProfessorUeps(professorId, uepIds) {
    await query(`DELETE FROM professor_ueps WHERE professor_id = $1`, [professorId]);
    if (uepIds.length === 0) return;
    const values = uepIds.map((_, i) => `($1, $${i + 2})`).join(", ");
    await query(
      `INSERT INTO professor_ueps (professor_id, uep_id) VALUES ${values}`,
      [professorId, ...uepIds]
    );
  },

  async concederUep(professorId, uepId) {
    await query(
      `INSERT INTO professor_ueps (professor_id, uep_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [professorId, uepId]
    );
  },

  /* Quando a Diretoria tira uma UEP de um Professor, quem da equipe dele
     estava justamente nessa UEP fica "solto" (uep_id = NULL) em vez de
     continuar com acesso a uma UEP que o professor não gerencia mais. */
  async clearEquipeUepsForaDoEscopo(professorId, keepUepIds) {
    if (keepUepIds.length === 0) {
      await query(
        `UPDATE users SET uep_id = NULL, updated_at = now()
         WHERE professor_id = $1 AND uep_id IS NOT NULL`,
        [professorId]
      );
      return;
    }
    await query(
      `UPDATE users SET uep_id = NULL, updated_at = now()
       WHERE professor_id = $1 AND uep_id IS NOT NULL AND uep_id <> ALL($2::int[])`,
      [professorId, keepUepIds]
    );
  },

  /* Trocar a senha encerra todas as sessões abertas da conta (quem tinha o
     token antigo, inclusive um invasor, é deslogado na próxima requisição).
     porTerceiro: a senha foi definida por outra pessoa (ver linkGoogleId). */
  async updatePassword(id, passwordHash, { porTerceiro = false } = {}) {
    await query(
      `UPDATE users
       SET password_hash = $2, sessao_versao = sessao_versao + 1,
           senha_de_terceiro = $3, senha_alterada_em = now(), updated_at = now(),
           criar_senha = CASE WHEN $3 THEN criar_senha ELSE false END
       WHERE id = $1`,
      [id, passwordHash, porTerceiro]
    );
  },

  /* Recuperação de senha (migration 017). Só o hash do token é guardado. */
  async criarRecuperacao(userId, tokenHash, minutos, ip) {
    await query(
      `UPDATE senha_recuperacao SET usado_em = now() WHERE user_id = $1 AND usado_em IS NULL`,
      [userId]
    );
    await query(
      `INSERT INTO senha_recuperacao (user_id, token_hash, expira_em, ip)
       VALUES ($1, $2, now() + make_interval(mins => $3), $4)`,
      [userId, tokenHash, minutos, ip]
    );
  },

  /* Consome o token numa tacada só: duas requisições com o mesmo link não
     conseguem usá-lo duas vezes. */
  async consumirRecuperacao(tokenHash) {
    const { rows } = await query(
      `UPDATE senha_recuperacao r SET usado_em = now()
       FROM users u
       WHERE r.token_hash = $1 AND r.usado_em IS NULL AND r.expira_em > now()
         AND u.id = r.user_id AND u.ativo
       RETURNING u.id, u.nome, u.email`,
      [tokenHash]
    );
    return rows[0] ?? null;
  },

  async encerrarSessoes(id) {
    await query(`UPDATE users SET sessao_versao = sessao_versao + 1 WHERE id = $1`, [id]);
  },

  async contarDiretoriaAtiva() {
    const { rows } = await query(`SELECT COUNT(*)::int AS n FROM users WHERE role = 'ADMIN' AND ativo`);
    return rows[0].n;
  },
};
