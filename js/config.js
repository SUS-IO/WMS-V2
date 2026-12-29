// ---------------------------------------------------------------
//  WMS configuration
//  Put your Supabase project values here (Project Settings > API).
//  The anon key is PUBLIC by design - security is enforced by the
//  Row Level Security rules in /supabase/03_security.sql.
// ---------------------------------------------------------------
export const CONFIG = {
  SUPABASE_URL: 'https://YOUR-PROJECT-REF.supabase.co',
  SUPABASE_ANON_KEY: 'YOUR-SUPABASE-ANON-KEY',
  APP_NAME: 'WMS',
  APP_FULL_NAME: 'Workshop Management System',
  // Name of the edge function used by the admin to create / manage logins
  ADMIN_FUNCTION: 'admin-users',
};

export const isConfigured = () =>
  CONFIG.SUPABASE_URL && !CONFIG.SUPABASE_URL.includes('YOUR-PROJECT') &&
  CONFIG.SUPABASE_ANON_KEY && !CONFIG.SUPABASE_ANON_KEY.includes('YOUR-SUPABASE');
