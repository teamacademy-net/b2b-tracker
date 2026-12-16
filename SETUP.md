# B2B Tracker: free setup on Supabase + GitHub Pages

The app is a set of web pages (hosted free on **GitHub Pages**) that talk to a free **Supabase** project
(database and PDF storage). There is nothing to install and no server to keep running.
Allow about 15 minutes.

> **Open portal: there is no login.** Anyone who has the app link can view, change and delete every
> customer, document and payment, and nobody's changes are recorded by name. Share the link only with
> your team, never post it publicly, and export a backup regularly (see the end of this guide).

> Try it first without any setup: open `index.html` through any local web server, or upload to GitHub Pages
> before step A. With an empty `js/config.js` the app runs in **demo mode** (data stays in that browser).

## A. Create the Supabase project (database)

1. Go to **supabase.com** › *Start your project* and sign in (signing in with GitHub is easiest).
2. *New project*: name it `b2b-tracker`, choose a strong database password (save it somewhere safe),
   pick the region closest to your team (for example *Mumbai* or *Frankfurt*), plan **Free**. Wait a minute.
3. Left menu › **SQL Editor** › *New query*. Open `supabase/schema.sql` from this folder, copy everything,
   paste it in and click **Run**. You should see "Success". This creates all tables, security rules, the
   41-programme list and the default company settings.
4. **Project Settings › API keys** (or *Data API*): copy the **Project URL** and the **anon / publishable** key.
   (Never use the `service_role` / secret key in the app.)

## B. Publish the app on GitHub Pages

1. On **github.com** › *New repository*: name `b2b-tracker`, **Public** (free GitHub Pages needs a public
   repository; only the app's code is in it, never your data), create.
2. *uploading an existing file* › drag in **everything inside** this folder (`index.html`, `css`, `js`,
   `vendor`, `assets`, `supabase`, ...), then *Commit changes*.
3. In the repository open `js/config.js` › pencil icon › paste the Project URL and key between the quotes:
   ```js
   SUPABASE_URL: "https://abcdefgh.supabase.co",
   SUPABASE_ANON_KEY: "eyJhbGciOi... or sb_publishable_..."
   ```
   *Commit changes*. (The anon key is meant to be in the web page. Because the portal is open, anyone
   with the link can use the data.)
4. Repository **Settings › Pages** › Source: *Deploy from a branch* › Branch: `main`, folder `/ (root)` › *Save*.
   After a minute the page shows your link: `https://YOUR-GITHUB-NAME.github.io/b2b-tracker/`
5. Open the link (no sign-in needed). Go to **Settings** and check the company details,
   numbering (next proposal / quotation / invoice number) and default notes.

## C. Share with your team

- Send your team the link. Everyone who opens it has the same full access; there are no accounts or roles.
- If you ever want a login again, tell Claude, or in `supabase/schema.sql` change `to anon, authenticated`
  back to `to authenticated` and add users in Supabase › *Authentication*.

## Good to know (free plans)

- **Supabase pauses a free project after 7 days with no activity.** Daily use keeps it awake; if it ever
  pauses, open the Supabase dashboard and click *Restore*: nothing is lost.
- Free Supabase has **no automatic backups**: use **Settings › Export all data (JSON)** in the app regularly
  (for example every Friday). Saved PDFs are also in Supabase › *Storage › documents*.
- Free limits (500 MB database, 1 GB file storage) are far more than this app needs for years of documents.
- **Updating the app later:** upload the changed files to the GitHub repository again; Pages updates in a minute.
