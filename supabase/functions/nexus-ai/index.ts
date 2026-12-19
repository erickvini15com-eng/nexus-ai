// ============================================================
// NEXUS AI — Edge Function (CÓDIGO PRONTO, AINDA NÃO PUBLICADO)
//
// Objetivo: guardar a chave de IA de cada usuário CRIPTOGRAFADA
// no servidor e chamar o provedor por ele, sem a chave nunca
// voltar para o navegador.
//
// Para publicar (depois que o projeto Supabase existir):
//   supabase functions deploy nexus-ai
//   supabase secrets set AI_KEYS_ENCRYPTION_KEY=<base64 de 32 bytes aleatórios>
//   (SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY já existem no ambiente)
//
// Ações (POST JSON, com o JWT do usuário logado no Authorization):
//   { action: "save_key", provider, key, model?, base_url? }
//   { action: "delete_key", provider }
//   { action: "key_status" }                 -> { keys: [{provider, hint, model}] }
//   { action: "chat", provider, system, messages: [{role, content}] }
// ============================================================
import { createClient } from "jsr:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

const enc = new TextEncoder();
const dec = new TextDecoder();

function b64(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes));
}
function unb64(s: string): Uint8Array {
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}

async function cryptoKey(): Promise<CryptoKey> {
  const secret = Deno.env.get("AI_KEYS_ENCRYPTION_KEY");
  if (!secret) throw new Error("AI_KEYS_ENCRYPTION_KEY não configurado");
  const raw = unb64(secret);
  if (raw.length !== 32) throw new Error("AI_KEYS_ENCRYPTION_KEY deve ter 32 bytes em base64");
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

async function encryptKey(plain: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await cryptoKey(), enc.encode(plain)),
  );
  const out = new Uint8Array(iv.length + ct.length);
  out.set(iv);
  out.set(ct, iv.length);
  return b64(out);
}

async function decryptKey(stored: string): Promise<string> {
  const all = unb64(stored);
  const iv = all.slice(0, 12);
  const ct = all.slice(12);
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, await cryptoKey(), ct);
  return dec.decode(pt);
}

const PROVIDERS = ["anthropic", "openai", "gemini", "compat"];

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Método não permitido" }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const authHeader = req.headers.get("Authorization") ?? "";

  // Identifica o usuário pelo JWT — nunca confiar em user_id vindo do corpo.
  const userClient = createClient(supabaseUrl, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: userData, error: userErr } = await userClient.auth.getUser();
  if (userErr || !userData.user) return json({ error: "Não autorizado" }, 401);
  const userId = userData.user.id;

  const admin = createClient(supabaseUrl, serviceKey);
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: "JSON inválido" }, 400);
  }
  const action = String(body.action ?? "");
  const provider = String(body.provider ?? "");

  try {
    if (action === "key_status") {
      const { data, error } = await admin
        .from("ai_keys")
        .select("provider, key_hint, model, base_url")
        .eq("user_id", userId);
      if (error) throw error;
      return json({
        keys: (data ?? []).map((k) => ({
          provider: k.provider,
          hint: k.key_hint,
          model: k.model,
          base_url: k.base_url,
        })),
      });
    }

    if (!PROVIDERS.includes(provider)) return json({ error: "Provedor inválido" }, 400);

    if (action === "save_key") {
      const key = String(body.key ?? "").trim();
      if (key.length < 8) return json({ error: "Chave inválida" }, 400);
      const { error } = await admin.from("ai_keys").upsert(
        {
          user_id: userId,
          provider,
          encrypted_key: await encryptKey(key),
          key_hint: "••••" + key.slice(-4),
          model: body.model ? String(body.model) : null,
          base_url: body.base_url ? String(body.base_url) : null,
        },
        { onConflict: "user_id,provider" },
      );
      if (error) throw error;
      return json({ ok: true, hint: "••••" + key.slice(-4) });
    }

    if (action === "delete_key") {
      const { error } = await admin
        .from("ai_keys")
        .delete()
        .eq("user_id", userId)
        .eq("provider", provider);
      if (error) throw error;
      return json({ ok: true });
    }

    if (action === "chat") {
      const { data: row, error } = await admin
        .from("ai_keys")
        .select("encrypted_key, model, base_url")
        .eq("user_id", userId)
        .eq("provider", provider)
        .maybeSingle();
      if (error) throw error;
      if (!row) return json({ error: "Nenhuma chave salva para este provedor" }, 400);
      const key = await decryptKey(row.encrypted_key);
      const system = String(body.system ?? "");
      const messages = Array.isArray(body.messages) ? body.messages : [];
      const model = String(body.model ?? row.model ?? "");
      if (!model) return json({ error: "Modelo não informado" }, 400);
      const text = await callProvider(provider, key, model, row.base_url, system, messages);
      return json({ text });
    }

    return json({ error: "Ação desconhecida" }, 400);
  } catch (e) {
    // Nunca devolver detalhes internos (nem a chave) para o cliente.
    console.error(e);
    return json({ error: "Erro interno ao processar a solicitação" }, 500);
  }
});

async function callProvider(
  provider: string,
  key: string,
  model: string,
  baseUrl: string | null,
  system: string,
  messages: Array<{ role: string; content: string }>,
): Promise<string> {
  if (provider === "anthropic") {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": key,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({ model, max_tokens: 1500, system, messages }),
    });
    const j = await r.json();
    if (!r.ok) throw new Error("provedor recusou a chamada");
    return (j.content ?? []).filter((b: { type: string }) => b.type === "text")
      .map((b: { text: string }) => b.text).join("");
  }
  if (provider === "gemini") {
    const r = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: messages.map((m) => ({
            role: m.role === "assistant" ? "model" : "user",
            parts: [{ text: m.content }],
          })),
        }),
      },
    );
    const j = await r.json();
    if (!r.ok) throw new Error("provedor recusou a chamada");
    return (j.candidates?.[0]?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? "").join("");
  }
  // openai e compatíveis (OpenRouter, Groq, DeepSeek, Mistral, Ollama...)
  const base = (provider === "openai" ? "https://api.openai.com/v1" : String(baseUrl ?? "")).replace(/\/$/, "");
  if (!base) throw new Error("base_url ausente");
  const r = await fetch(base + "/chat/completions", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer " + key },
    body: JSON.stringify({
      model,
      max_tokens: 1500,
      messages: [{ role: "system", content: system }, ...messages],
    }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error("provedor recusou a chamada");
  return j.choices?.[0]?.message?.content ?? "";
}
