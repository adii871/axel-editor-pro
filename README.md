# AXEL EDITOR PRO V3.0

A dark creator-community frontend backed by Supabase. Includes real email/password authentication, approval-gated membership, posts, private media uploads, likes, comments, creator discovery, follows and admin membership review.

## 1. Create a Supabase project
1. Create a project at https://supabase.com/dashboard.
2. Open **Project Settings → API**.
3. Copy the Project URL and anon/publishable key.
4. Put them into `config.js`:
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY`
5. Never use the `service_role` key in frontend files or GitHub.

## 2. Create the database
1. Open **SQL Editor** in the Supabase dashboard.
2. Open `supabase/schema.sql`, copy the full contents and run it.
3. The SQL creates tables, indexes, row-level security policies, a new-user trigger and a private media bucket.

## 3. Make yourself the first admin
1. Register through the site using your own email.
2. Confirm your email if Supabase email confirmation is enabled.
3. In Supabase **Authentication → Users**, copy your user UUID.
4. In SQL Editor run this, replacing the placeholder with your UUID:

```sql
update public.profiles
set role = 'admin', status = 'approved'
where id = 'YOUR_AUTH_USER_UUID';
```

Do not make all users admins. Admin approval is performed inside the website after you sign in again.

## 4. Configure authentication
In Supabase **Authentication → URL Configuration**:
- Add your local test URL, for example `http://localhost:5500`.
- Add your deployed website URL, for example `https://YOUR-USERNAME.github.io/axel-editor-pro/`.
- Set the Site URL to your primary deployed URL.

For email confirmation, configure an email provider in Supabase. For a production community, use a verified sender/domain and sensible rate limits.

## 5. Run locally
Because this uses browser JavaScript modules/CDN and Supabase Auth redirects, run it through a local web server rather than opening `index.html` as a file.

Example:
```bash
python -m http.server 5500
```
Then visit `http://localhost:5500`.

## 6. Deploy with GitHub Pages
1. Upload the contents of this folder to the root of a GitHub repository.
2. In GitHub open **Settings → Pages**.
3. Select **Deploy from a branch**, choose `main` and `/(root)`, then Save.
4. Add the resulting Pages URL to Supabase Auth redirect URLs.

GitHub Pages hosts the frontend only. Supabase provides authentication, database and media storage.

## Features in this starter
- Sign up, sign in, sign out and password reset
- New users receive `pending` status automatically
- Admin can approve or reject membership requests
- Approved-only community feed
- Create posts with text and image/video media (20 MB max)
- Likes, comments, creator directory and follows
- Private media bucket with short-lived signed URLs
- Row Level Security on application tables and media

## Important launch checklist
- [ ] Replace Supabase placeholders in `config.js`
- [ ] Run `supabase/schema.sql`
- [ ] Set up your first admin account
- [ ] Configure Auth site/redirect URLs and email confirmation
- [ ] Test with a normal pending account and an approved account
- [ ] Test RLS with a second account
- [ ] Add a privacy policy, community guidelines, report/block workflows and moderation process before inviting the public

## Current scope / production hardening
This is a working starter, not a fully audited production social network. It does not yet include direct messaging, push notifications, post reporting/blocking UI, automated moderation, account deletion/export, rate limiting, or a full privacy/legal policy. Add those before broad public launch. Consider a server-side moderation and abuse-prevention layer. Do not collect unnecessary personal information.
