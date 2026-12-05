
export const CONFIG = {
  SUPABASE_URL: 'https://mltkajgzhlffxudkkyam.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_BlXZUbWioyL0JQJ694pHtg_O0M1T6xg',
  APP_NAME: 'WMS',
  APP_FULL_NAME: 'Workshop Management System',

  ADMIN_FUNCTION: 'admin-users',
};

export const isConfigured = () =>
  CONFIG.SUPABASE_URL && !CONFIG.SUPABASE_URL.includes('YOUR-PROJECT') &&
  CONFIG.SUPABASE_ANON_KEY && !CONFIG.SUPABASE_ANON_KEY.includes('YOUR-SUPABASE');
