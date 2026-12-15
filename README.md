# OleoRadar

[Open the live dashboard](https://is.gd/oleoradar) · [Direct GitHub Pages link](https://excelmm.github.io/oleo_crysanthemum/)

OleoRadar tracks oleochemicals competitors, industry news, company filings and financial performance. The team-facing dashboard asks visitors to enter the shared OleoRadar password. It remembers access on the same browser for 30 days and provides a Sign out button.

## Using the dashboard

- **News** brings Competitor and Industry coverage together. Filter by date, source, topic or any combination of High, Medium and Low priority. Article headlines are presented in English.
- **Reports** lets you browse company filings by company, reporting period and report type. Entries link to the original filings or company archives.
- **Financial Summary** shows annual company results and peer comparisons. Use the original reporting currency or convert to USD or SGD where exchange rates are available.

For articles published **before 1 December 2026**, the date shown is the publication date. For articles published **from 1 December 2026 onward**, it is the first recorded crawl date in Singapore time. News sorting, date filters and CSV exports follow this rule. If the crawl date is unavailable, the article appears under **All dates**.

## Hosting and updates

GitHub Pages serves the public dashboard and [catalog](https://excelmm.github.io/oleo_crysanthemum/catalog.json) from the `gh-pages` branch. The crawler is scheduled for **9am Singapore time daily**. Published updates appear when you open or refresh the dashboard. The owner-only crawler maintains the watchlist, crawl history and unpublished candidates separately.

The default branch contains the local tracker code and sample configuration. The `gh-pages` branch contains the deployed dashboard, public catalog and `access.json`. The access file contains a salted PBKDF2-SHA256 password verifier, and the original password is never stored. To rotate the shared password, replace the salt and verifier with newly derived values; existing remembered sessions will expire on the next visit. Keep the access screen in `index.html` when making future dashboard changes.

The password screen is a convenience gate for visitors. GitHub Pages and the GitHub repository are public, so the underlying source and catalog remain accessible directly. Store only public information in this edition.

## Run the local tracker

Use Python 3.10 or newer. Add sources to `sources.json`. Each source has an `id`, `company`, `type` (`News`, `Reports` or `Industry`), `url`, optional `feed`, `keywords`, `exclude` and `active` status. Use sources that permit crawling.

```sh
python -m unittest test_tracker
python tracker.py --out Crysanthemum.html
python tracker.py --refresh --out Crysanthemum.html
```

Open the generated HTML file in a browser. To load a local archive, pass `--news-archive local/news-archive.json`. Archive entries use a verified publication date in the `date` field (`YYYY-MM-DD`). Keep local crawl data under `local/`.

The `worker/` and `drizzle/` directories provide a starting point for a private D1-backed crawler. Supply your own hosting configuration, watchlist and optional baseline. Use `node scripts/build-worker.mjs` to build the Worker and `node scripts/validate-artifact.mjs` to check its output.
