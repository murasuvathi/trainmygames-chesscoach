# Turning on accounts (Supabase) - about 30 minutes

Accounts are OFF until you finish step 6. Nothing breaks while they are off.

## 1. Create the project
1. Sign up at supabase.com and create a project (choose the region closest to your players; pick a strong database password and keep it in a password manager).
2. Free is fine for testing. For a public launch use **Pro (about $25/month)**: free projects pause after 1 week of inactivity and have no backups.

## 2. Create the table and rules
SQL Editor > New query > paste the whole of `supabase/schema.sql` > Run.
This creates one row per user and rules so each person can only read and change their own row, plus a "delete my account" function.

## 3. Web address
Authentication > URL Configuration:
- Site URL: `https://murasuvathi.github.io/trainmygames-chesscoach/`
- Redirect URLs: add the same address (and `http://localhost:8803/` if you test locally).

## 4. Sign-in methods
- **Email**: Authentication > Providers > Email. Keep "Confirm email" ON. Set the minimum password length to 8.
- **Google**: create an OAuth client in Google Cloud Console (Credentials > OAuth client ID > Web application). Authorised redirect URI = the "Callback URL" shown on Supabase's Google provider page. Paste the client ID and secret into Supabase. While the Google consent screen is in "Testing" only test users can sign in; click "Publish app" for the public (basic profile and email scopes normally need no long review).

## 5. Email that works for real users (required for a public launch)
The built-in sender allows only 2 emails an hour. Authentication > Emails > SMTP Settings: add a transactional email service (for example Resend, Brevo or Postmark; check their current free limits) and a sending domain you own.
CAPTCHA (recommended): create a free Cloudflare Turnstile widget (dash.cloudflare.com > Turnstile, add your site address). In Supabase: Authentication > Attack Protection > enable CAPTCHA, provider Turnstile, paste the SECRET key there. Then paste the PUBLIC site key into `turnstileSiteKey` in `js/cloud-config.js`. Turn both on together: if Supabase requires CAPTCHA but the site key is empty, email sign-up is refused. Google sign-in is not affected.

## 6. Switch it on
Project Settings > API: copy the **Project URL** and the **anon / publishable** key into `js/cloud-config.js`:

    export const CLOUD = { url: 'https://xxxx.supabase.co', anonKey: 'eyJ...' };

The anon key is meant to be public. NEVER put the `service_role` / secret key in this repository.

## 7. Test before announcing
- Create an account with email, confirm, sign in on a second browser: puzzle progress should appear there.
- With two different accounts, check neither can see the other's data (Supabase > Table Editor shows each row's user_id).
- Try "Delete my account": the user and the row should disappear from Authentication > Users and the table.

## Before going public
- Write a privacy policy and terms and link them; add a contact email. Please get legal advice about children's privacy (COPPA in the US and similar rules elsewhere). This file is not legal advice.
- Add `supabase.co` to the privacy wording you publish elsewhere (e.g. LinkedIn post, Play/App Store listings).
