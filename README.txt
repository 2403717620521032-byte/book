BOOKSWAP - static version for GitHub Pages (free) + Supabase (free backend)
===========================================================================
GitHub Pages hosts the website. Supabase provides login, database and chat storage.

IMPORTANT (fixes "requests / messages not working"):
  Supabase now needs explicit GRANTs on new tables. supabase_setup.sql in this version includes them.
  If you used an older version: open Supabase -> SQL Editor -> paste ALL of the new supabase_setup.sql -> Run
  (it is safe to run again; your data is kept). Then redeploy. If anything fails, open /#/diag on your site
  (e.g. https://yoursite.vercel.app/#/diag). The home (landing) page is at /#/home to see exactly which part is broken.

STEP 1 - Create the Supabase project (free)
  1. Go to https://supabase.com -> sign up -> New project (any name/password, choose a nearby region).
  2. Wait until the project is ready.

STEP 2 - Create the tables
  1. Left menu -> SQL Editor -> New query.
  2. Open supabase_setup.sql, copy EVERYTHING, paste, click RUN. It should say "Success".

STEP 3 - Turn OFF email confirmation (so login works immediately)
  Left menu -> Authentication -> Sign In / Providers (or "Providers") -> Email ->
  switch OFF "Confirm email" -> Save.

STEP 4 - Copy your keys into config.js
  Left menu -> Project Settings -> API Keys.
  - Project URL (looks like https://abcdxyz.supabase.co)  ->  SUPABASE_URL
  - Publishable key (sb_publishable_...) or the legacy "anon" key  ->  SUPABASE_ANON_KEY
  Never use the "secret" / "service_role" key.

STEP 5 - Put it on GitHub, then deploy on Vercel (free)
  1. Create a NEW GitHub repo. Unzip this folder and upload the FILES INSIDE it (index.html, app.js,
     style.css, config.js, supabase_setup.sql, README.txt, .nojekyll) to the ROOT of the repo.
     index.html must be at the top level. Do not upload the zip itself. There are NO php files here.
  2. Go to https://vercel.com -> sign in with GitHub -> Add New -> Project -> import your repo.
  3. Framework Preset: "Other". Leave Build Command and Output Directory empty. Click Deploy.
  4. Open the link Vercel gives you (like https://yourapp.vercel.app).
  (GitHub Pages also works: Repo -> Settings -> Pages -> Deploy from branch main, / (root).)

STEP 6 - Test
  Register two users (normal window + incognito window). User A adds a book, user B adds a book,
  B clicks "Request Swap & Chat", A opens Messages, they chat, A clicks Accept -> both see the
  other person's mobile number.

NOTES
- Phone numbers are protected in the database itself: nobody can read another user's number until
  a swap between them is accepted.
- Free Supabase projects pause after ~1 week of no use; click "Restore" in the dashboard if that happens.
- Chat refreshes every ~2.5 seconds.
