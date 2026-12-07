// Endereço do banco e chave PÚBLICA (pode ficar à vista: quem protege os
// dados são as regras de acesso do banco, não esta chave).
// Nunca colocar aqui a chave secreta (service_role).
export const SUPABASE_URL = 'https://cfcglrpxkdfxhhlkczkt.supabase.co';
export const SUPABASE_CHAVE_PUBLICA = 'sb_publishable_RQ28SoDTop2_ZarWhSIM9g_YRubpS_0';

// Tudo do Hub mora no schema "hub" — nunca nas tabelas do Nupemec/Cejusc/NEJUL.
export const SCHEMA = 'hub';
