# Startup Radar

Finds US and Canadian startups that raised money in the last 90 days, then checks each one's job board for intern and junior software roles.

**Start:** double-click `Start Startup Radar.command`, or run `node server.js` and open http://localhost:4477. Needs Node 22+. The first start installs its libraries. Everything except **Write with AI** works without an account.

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

A role is closed only after 30 hours missing, and only if its job site answered, so one failed request doesn't wipe good data. If a job site doesn't answer twice in one search, its roles from the last 3 days are kept. A search that finds under 40% of the previous startups is rejected. Your resume, notes and saved companies are never sent to the database.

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

Message drafts use `data/profile.json`, which was filled in from your resume. Edit it under **My details**. Drafts pick the project closest to each startup and only mention skills found in both your resume and the posting.

## Write with AI
Sign in once: `ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart`. Usage is billed to your Claude Console account. Pressing it sends your resume text, name, email and the posting to Anthropic. It uses Claude Opus 5.6, which keeps requests for 30 days, and falls back to another Claude model if a request is declined.

**Copy prompt for any AI** needs no setup: paste the result into any chatbot.

Your saved companies and notes are in `data/my-tracker.json`. Tests: `npm test`.
