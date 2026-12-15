# OleoRadar protected team edition

The production catalog is maintained on the `gh-pages` branch, together with the existing dashboard. Cloudflare Workers serves only the two files staged into `team-dist`. All asset requests go through the Worker before serving content.

## Deploy Cloudflare Workers

Connect the repository to Workers Builds and select `gh-pages` as the production branch with root directory `/`. Create the Worker with the name `oleoradar-team`. Use:

- Build command: `node stage-team-assets.mjs`
- Deploy command: `npx wrangler deploy`
- Disable non-production preview builds.

Configure two private runtime secrets in the Cloudflare dashboard: `TEAM_PASSWORD` (a randomly generated shared password, at least 16 characters) and `SESSION_SECRET` (independent random value, at least 32 characters). The worker returns 503 until both secrets and its rate-limiting binding are available. Never write either value into source control. Changing either secret invalidates existing 30-day sessions.

Test with `node test-team-worker.mjs` and verify the deployed login and logout, direct anonymous access to `/catalog.json` (401), and the authenticated catalog. The anonymous HEAD response for `/catalog.json` remains 401 and includes an SHA-256 digest of the deployed catalog, allowing the daily publication check to compare the exported file without distributing a team password.

## Cutover

Once the protected host passes the checks, update the private Site to serve its own approved catalog and update its crawl verification to compare the protected deployment's catalog SHA-256. Keep daily commits on this branch and let Workers Builds deploy them. Disable the old GitHub Pages site and make the repository private so a direct repository link cannot bypass authentication. Check anonymous access to the old Pages and raw repository URLs after cutover. Share only the protected URL.
