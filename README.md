# EVGO corporate website (www.evgo.earth)

Static site: plain HTML and CSS, no build step. Open `index.html` in a browser to preview,
or serve the folder locally with `python3 -m http.server` from this directory.

- `index.html`: all sections (About and vision, Mobility, Charging infrastructure, Our chargers, Contact)
- `styles.css`: responsive layout for phones, tablets, laptops and desktops
- `assets/`: logo, favicon and optimized photos

## Hosting

Any static host works (Netlify, Vercel, Cloudflare Pages, GitHub Pages). Publish the
repository root as the site root.

The domain's DNS is at GoDaddy and GoDaddy email is in use. When pointing the domain at the
host, change only the website records (the `@` A record and the `www` CNAME). Do not change
the MX, SPF/TXT or other email records.

## Safety check before changes go live

`node scripts/check-site.js origin/main` (also runs automatically on every pull request) checks that
every stylesheet's `{ }` blocks are closed, that every script has no syntax errors, and that when a
stylesheet or script changes, every page linking it gets a new `?v=` version tag. After merging, wait
2 to 3 minutes for GitHub Pages to finish deploying before opening the site, or the browser may keep
the old copy.
