/*
  PlayPixo settings. This file is safe to be public.

  DEMO MODE (default): leave the two Supabase lines empty. Accounts and published games
  are then stored only in the visitor's own browser, which is perfect for trying the site.

  CLOUD MODE: create a free Supabase project, run supabase_setup.sql in it, then paste its
  Project URL and "anon public" key below. Everyone then shares one library and real
  email accounts. See README.md for the 5-minute walkthrough.
*/
window.PLAYPIXO_CONFIG = {
  supabaseUrl: '',      // e.g. 'https://abcdxyz.supabase.co'
  supabaseAnonKey: '',  // the "anon public" key (it is designed to be public)
  repoUrl: 'https://github.com/subaru2-77/playpixo'
};
