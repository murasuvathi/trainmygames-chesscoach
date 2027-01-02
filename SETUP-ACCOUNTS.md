# Turning on Google sign-in (about 20 minutes, no cost)

Accounts are OFF until you finish step 4. The site works normally while they are off.

How it works: a player signs in with Google; the app saves a small progress file in a hidden app folder
in THAT PLAYER'S OWN Google Drive. You run no server or database and cannot see their data.
Games and analysis are never uploaded. Young children use a parent's Google account.

## 1. Google Cloud project
1. Go to console.cloud.google.com and create a project (for example "Chess Coach").
2. APIs & Services > Library > search "Google Drive API" > Enable.

## 2. Consent screen (what players see)
APIs & Services > OAuth consent screen (may be called "Google Auth Platform" > Branding / Audience / Data access):
- User type: **External**. App name: Chess Coach. Support email: yours.
- Authorised domain: `github.io` is shared, so add your own domain later if you get one. Add links to your privacy page
  (`https://murasuvathi.github.io/trainmygames-chesscoach/#privacy`) and a home page.
- Data access (scopes): add `.../auth/drive.appdata` and `.../auth/userinfo.email` (openid/email). Both are low-sensitivity scopes.
  Do NOT add any other Drive scope.
- Audience: while "Testing", only test users you list can sign in and their sign-in expires after 7 days.
  When ready, click **Publish app** (In production). Google may ask for brand checks (logo, domain ownership);
  follow what the console shows. Check Google's current rules for low-sensitivity scopes.

## 3. Client ID
APIs & Services > Credentials > Create credentials > OAuth client ID > **Web application**.
- Authorised JavaScript origins: `https://murasuvathi.github.io` (and `http://localhost:8803` for local tests).
- No redirect URI is needed. Copy the **Client ID** (ends in `.apps.googleusercontent.com`).
  There is no secret to use. Never put a client secret in this repository.

## 4. Switch it on
Paste the Client ID into `js/cloud-config.js`:

    export const CLOUD = { googleClientId: '1234-abcd.apps.googleusercontent.com' };

Commit and push (or send the ID to Claude).

## 5. Test before announcing
- Sign in with a test Google account; solve a puzzle; sign in on a second browser: the progress should appear.
- In the Google Account > Security > Third-party access page the app should appear, and "Delete online copy and
  disconnect" in the app should remove the file and the access.
- Check the behaviour when the session expires (about an hour): the account button shows an amber dot and a tap reconnects.

## Before going public
- Write a privacy policy and terms and link them; add a contact email. Please get legal advice about children's privacy
  (COPPA in the US and similar rules elsewhere). This file is not legal advice.
