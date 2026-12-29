// ---------------------------------------------------------------
//  WMS configuration
//  Put your Supabase project values here (Project Settings > API).
//  The anon key is PUBLIC by design - security is enforced by the
//  Row Level Security rules in /supabase/03_security.sql.
// ---------------------------------------------------------------
export const CONFIG = {
  SUPABASE_URL: 'https://uapokujxttcphkuftkzc.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_DATxe_3YpWMCHvI5Wy1W8g_LvH2IA_S',
  APP_NAME: 'WMS',
  APP_FULL_NAME: 'Workshop Management System',
  // Name of the edge function used by the admin to create / manage logins
  ADMIN_FUNCTION: 'admin-users',
};

export const isConfigured = () =>
  CONFIG.SUPABASE_URL && !CONFIG.SUPABASE_URL.includes('YOUR-PROJECT') &&
  CONFIG.SUPABASE_ANON_KEY && !CONFIG.SUPABASE_ANON_KEY.includes('YOUR-SUPABASE');
