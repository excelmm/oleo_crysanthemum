# Crysanthemum

An oleochemicals news and competitor tracker. Oleo news and Industry News open on the current Singapore crawl date. The date selector opens saved runs, and CSV exports follow the selected date and filters.

This public repository contains the code and empty configuration files, not the private watchlist, data, deployed Site configuration, credentials, or crawl results.

## Local setup

Use Python 3.10 or newer. Add the sources you want to monitor to `sources.json` before crawling. A source has `id`, `company`, `type` (News, Reports or Industry), `url`, `feed` (optional, use an empty string when unused), `keywords`, `exclude` and `active`. Use only sources that allow crawling.

```sh
python -m unittest test_tracker
python tracker.py --out Crysanthemum.html
python tracker.py --refresh --out Crysanthemum.html
```

Open the resulting HTML file in your browser. To bring older saves into the date picker, pass crawl states to `news_archive.py --state ... --out local/news-archive.json`, then build with `tracker.py --news-archive local/news-archive.json`. Keep archive files under `local/`.

## Private hosted worker

The `worker/` and `drizzle/` directories contain the hosted crawler and its database migrations. Provision your own private D1-backed site and put its host configuration under `.openai/`. Supply your own worker sources and optional baseline. Generate `worker/dashboard.html` with `python tracker.py --preview --live --out worker/dashboard.html` and run `node scripts/build-worker.mjs` followed by `node scripts/validate-artifact.mjs`. Apply migrations in order. The daily report and the hosted manual crawler use separate stores.
