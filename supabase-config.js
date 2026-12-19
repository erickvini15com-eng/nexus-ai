// ============================================================
// Configuração do Supabase — PREENCHA com os dados do SEU projeto
// Supabase Dashboard → Project Settings → API
//   url:     "Project URL"            (ex.: https://abcdefgh.supabase.co)
//   anonKey: "anon public" / publishable key
//
// A anon/publishable key é PÚBLICA por design: ela pode ficar no
// código do site. Quem protege os dados é o Row Level Security (RLS)
// configurado nas migrations. NUNCA coloque aqui a chave
// "service_role" / secret — essa é secreta e só pode existir no servidor.
// ============================================================
window.NEXUS_SUPABASE_CONFIG = {
  url: "COLE_AQUI_A_PROJECT_URL",
  anonKey: "COLE_AQUI_A_ANON_PUBLIC_KEY"
};
