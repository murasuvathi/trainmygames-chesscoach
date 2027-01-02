// Account sync is OFF until these two values are filled in (see SETUP-ACCOUNTS.md).
// Both are safe to publish: the anon key only works within the row rules in supabase/schema.sql.
// NEVER put a "service_role" key in this file.
// turnstileSiteKey: optional. The PUBLIC site key from Cloudflare Turnstile; leave '' if CAPTCHA is off in Supabase.
// If you switch CAPTCHA on in Supabase you MUST fill this in, or email sign-up will be refused.
export const CLOUD = { url: '', anonKey: '', turnstileSiteKey: '' };
