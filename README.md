# Barkada Planner

A small web page for getting friends to agree on dates. Each plan has a date range, a few
date options to vote on, and key dates. Everyone types their name, taps the days they're
free, and the page shows a heat map, how each option is doing, and the best stretches of days.

Live: https://gregor-posadas.github.io/barkada-planner/

## How it's built
- Static site on GitHub Pages: `index.html`, `style.css`, `app.js`.
- Data lives in a Google Sheet. `apps-script/Code.gs` is the Sheet's Apps Script web app
  (Deploy > Web app, execute as me, access: anyone). Its `/exec` URL goes in `config.js`.
- With `config.js` blank, the page runs in local mode from `seed.js` (this browser only).

## New plans
Open the home page and use "Start a new plan", or "Edit this plan" at the bottom of a plan.
