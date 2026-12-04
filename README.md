# EVGO corporate website (www.evgo.earth)

Static site: plain HTML, CSS and JavaScript, no build step. Open `index.html` in a browser to preview,
or serve the folder locally with `python3 -m http.server` from this directory.

- `index.html`: the public website (About, Mobility, Energy and charging stations, charging cost
  calculator, Hospitality, Manufacturing, enquiry form, Contact). Styles in `styles.css`.
- `documents.html`: Download Center. Visitors verify their email with a code, then download files
  from the private Supabase bucket `documents` (`assets/documents.js`).
- `assets/enquiry.js`: enquiry form, sent through the Supabase Edge Function `supabase/functions/enquiry`.
- `pilots/`: Pilots portal (internal, sign-in required, hidden from search): `index.html`, `app.js`,
  `pilots.css`. Database rules and tables in `supabase/pilots.sql` (safe to re-run, never deletes data).
- `assets/`: logo, icons, photos, the Supabase library and the public project settings
  (`documents-config.js`, publishable key only).
- `supabase/`: SQL for the Download Center (`setup.sql`), enquiries (`enquiries.sql`) and the portal.

## Hosting

GitHub Pages from the `main` branch (custom domain in `CNAME`). Changes go live 1 to 3 minutes after
merging. The domain's DNS is at GoDaddy and GoDaddy email is in use: never change the MX, SPF/TXT or
other email records.

## Safety check before changes go live

`node scripts/check-site.js origin/main` (also runs automatically on every pull request) checks that
every stylesheet's `{ }` blocks are closed, that every script has no syntax errors, and that when a
stylesheet or script changes, every page linking it gets a new `?v=` version tag. After merging, wait
2 to 3 minutes for GitHub Pages to finish deploying before opening the site, or the browser may keep
the old copy.
