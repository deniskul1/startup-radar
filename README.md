# Startup Radar

Finds US and Canadian startups that raised money in the last 90 days, then checks each one's job board for intern and junior software roles.

**Start:** double-click `Start Startup Radar.command`, or run `node server.js` and open http://localhost:4477. Needs Node 22+. The first start installs its libraries. No account needed.

## Automatic search every 12 hours
Without setup, results live in `data/` and refresh only while the app is open. To keep searching with your computer off:

1. Create a free [Supabase](https://supabase.com) project. Press **Connect** and copy the **Session pooler** string (the direct one needs IPv6, which GitHub doesn't have).
2. Copy `.env.example` to `.env`, paste the string and put in your database password. Run `npm run refresh`: it creates the tables and fills them.
3. On GitHub, add the same string under **Settings > Secrets and variables > Actions** as `DATABASE_URL`.
4. Open **Actions > Find new startups and jobs > Run workflow** to check it. After that it runs at 10:23 and 22:23 UTC.

```
GitHub Actions (every 12h) -> refresh.js -> Postgres (Supabase) -> server.js on your computer
```

| Table | Holds |
|---|---|
| `startups` | One row per company, with its latest score and job board |
| `rounds` | Funding rounds, so a second raise is kept as history |
| `jobs` | Every role seen, with `first_seen`, `last_seen` and `closed_at` |
| `runs` | One row per search: sources that answered, new and closed roles |
| `visitors` | One scrambled number per browser per month |

A role is closed only after 30 hours missing, and only if its job site answered, so one failed request doesn't wipe good data. If a job site doesn't answer twice in one search, its roles from the last 3 days are kept. A search that finds under 40% of the previous startups is rejected.

A full search takes about six minutes, because Y Combinator's job pages are read slowly to stay within its request limit.

GitHub turns off schedules in public repositories after 60 days without activity. The Actions tab has a button to turn it back on.

## The three groups
- **Apply now**: an intern or junior software role is open.
- **Hiring engineers**: software roles are open, but none is labelled for beginners. Worth a direct message.
- **Just funded**: no software role found. They may be about to hire, or their board could not be found.

## Where data comes from
- Funding: AlleyWatch, BetaKit, PR Newswire, SiliconANGLE, TechCrunch, The SaaS News, GeekWire, and recent Y Combinator batches.
- Jobs: Ashby, Greenhouse, Lever, Workable, Rippling and YC job pages.

## Know the limits
- Startups that announce nowhere above are missed. NYC, YC and Canadian companies are covered best.
- "Matched by description" means the board was found by name and compared with the funding story. Check it is the right company.
- Levels are read from job titles and descriptions, so read the posting before applying.
- YC amounts are YC's standard $500K deal, not a separate round.

## Saved companies
Save, Applied and Hide are kept in your browser's local storage. They are never sent to the server or shared between browsers, and clearing site data removes them.

## Running it as a website
**On Render, free:** choose **New > Blueprint**, pick this repository and paste `DATABASE_URL` when asked. `render.yaml` sets everything else, including a random `STATS_KEY`. Free sites sleep after 15 quiet minutes and take about a minute to wake.

**Anywhere else:** set `DATABASE_URL` and `PUBLIC=1`, then run `node server.js`. Public mode is read-only, and there is no way to start a search from the site. It listens on `PORT`.

**Visitor count:** each browser makes a random number and sends it once a month. The server stores only a hash of that number and the month: no names, IP addresses or saved companies. To see the monthly average on the site, set `STATS_KEY` to a long random string (16+ characters) and open the site once with `#stats=YOUR_KEY` on the end. That browser then shows the numbers in the footer and isn't counted. The copy on your own computer always shows them.

Tests: `npm test`.
