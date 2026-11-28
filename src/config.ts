// Projet Supabase (comptes, synchronisation, temps réel).
// Ces deux valeurs sont publiques par conception : la sécurité vient des règles d'accès
// (Row Level Security) définies dans supabase/schema.sql. Ne jamais mettre ici la clé « secret ».
export const SUPABASE_URL: string = import.meta.env.VITE_SUPABASE_URL || ''
export const SUPABASE_KEY: string = import.meta.env.VITE_SUPABASE_KEY || ''
