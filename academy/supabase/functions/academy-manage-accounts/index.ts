const base = Deno.env.get("SUPABASE_URL") ?? "";
const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const origins = new Set(["https://www.protocolo.me", "https://protocolo.me", "https://peas8810.github.io"]);
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const emailFormat = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function request(path: string, key: string, token: string, method = "GET", body?: object) {
  return fetch(base + path, {
    method,
    headers: { apikey: key, authorization: token, "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    redirect: "error",
    signal: AbortSignal.timeout(9000),
  });
}

async function serviceRows(table: string, params: Record<string, string>) {
  const response = await request(`/rest/v1/${table}?${new URLSearchParams(params)}`, service, `Bearer ${service}`);
  if (!response.ok) throw new Error("Consulta administrativa indisponível");
  return await response.json();
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  const headers = new Headers({ "Cache-Control": "no-store", "Vary": "Origin" });
  if (origin && origins.has(origin)) headers.set("Access-Control-Allow-Origin", origin);
  headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
  headers.set("Access-Control-Allow-Headers", "authorization, apikey, content-type, x-client-info");
  const reply = (status: number, body: object) => Response.json(body, { status, headers });
  if (origin && !origins.has(origin)) return reply(403, { error: "Origem não autorizada." });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return reply(405, { error: "Use POST." });
  const token = req.headers.get("authorization") ?? "";
  if (!token.startsWith("Bearer ")) return reply(401, { error: "Entre no painel administrativo." });

  try {
    const actorResponse = await request("/auth/v1/user", anon, token);
    if (!actorResponse.ok) return reply(401, { error: "Sessão inválida. Entre novamente no painel." });
    const actor = await actorResponse.json();
    const admins = await serviceRows("academy_admin_members", {
      select: "user_id", user_id: `eq.${actor.id}`, enabled: "eq.true", role: "eq.SUPER_ADMIN", limit: "1",
    });
    if (!admins.length) return reply(403, { error: "A gestão de contas exige acesso de administrador geral." });

    const input = await req.json().catch(() => null);
    if (!input || !["create", "update"].includes(input.action)) {
      return reply(400, { error: "Selecione uma operação de cadastro ou edição." });
    }
    const creating = input.action === "create";
    const email = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
    const password = typeof input.password === "string" ? input.password : "";
    if ((creating || email) && (email.length > 254 || !emailFormat.test(email))) {
      return reply(400, { error: "Informe um e-mail válido." });
    }
    if ((creating || password) && (password.length < 12 || new TextEncoder().encode(password).length > 72)) {
      return reply(400, { error: "A senha deve ter pelo menos 12 caracteres e no máximo 72 bytes." });
    }
    if (!creating && !email && !password) return reply(400, { error: "Informe o novo e-mail ou uma nova senha." });

    let endpoint = "/auth/v1/admin/users";
    const changes: Record<string, unknown> = {};
    if (email) changes.email = email;
    if (password) changes.password = password;
    if (creating) {
      changes.email_confirm = true;
      changes.app_metadata = { academy_admin_created: true };
    } else {
      if (typeof input.userId !== "string" || !uuid.test(input.userId)) {
        return reply(400, { error: "Selecione uma conta cadastrada." });
      }
      const userId = `eq.${input.userId}`;
      endpoint += `/${input.userId}`;
      const [members, profiles, protocols, target] = await Promise.all([
        serviceRows("academy_admin_members", { select: "user_id", user_id: userId, limit: "1" }),
        serviceRows("academy_profiles", { select: "user_id", user_id: userId, limit: "1" }),
        serviceRows("academy_requests", { select: "id", user_id: userId, limit: "1" }),
        request(endpoint, service, `Bearer ${service}`),
      ]);
      if (members.length) return reply(403, { error: "Contas administrativas devem ser alteradas pelo próprio titular." });
      if (target.status === 404) return reply(404, { error: "Conta não encontrada." });
      if (!target.ok) throw new Error("Conta indisponível");
      const account = await target.json();
      const reviewAccount = account.app_metadata?.academy_review_demo === true;
      if (reviewAccount && email) {
        return reply(400, { error: "A conta de demonstração tem e-mail fixo. Você pode alterar a senha." });
      }
      if (!reviewAccount && !profiles.length && !protocols.length && account.app_metadata?.academy_admin_created !== true) {
        return reply(403, { error: "Esta conta ainda não está vinculada ao Academy. Peça ao titular que entre no portal." });
      }
    }

    const saved = await request(endpoint, service, `Bearer ${service}`, creating ? "POST" : "PUT", changes);
    if (saved.ok) return reply(creating ? 201 : 200, { ok: true });
    const { error_code: code, code: alternateCode } = await saved.json().catch(() => ({}));
    const reason = code || alternateCode;
    if (["email_exists", "user_already_exists", "identity_already_exists"].includes(reason)) {
      return reply(409, { error: "Já existe uma conta com esse e-mail. Busque o cadastro existente para editá-lo." });
    }
    if (reason === "weak_password") return reply(400, { error: "A senha foi recusada pela política de segurança. Escolha outra." });
    if (saved.status >= 500) throw new Error("Autenticação indisponível");
    return reply(400, { error: "O serviço de autenticação recusou os dados informados." });
  } catch {
    return reply(502, { error: "A gestão de contas está temporariamente indisponível. Tente novamente." });
  }
});
