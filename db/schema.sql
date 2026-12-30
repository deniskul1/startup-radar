-- Startup Radar schema. Safe to run repeatedly.
create table if not exists runs (
  id           bigint generated always as identity primary key,
  finished_at  timestamptz not null,
  sources      jsonb not null,              -- rounds found per news source
  skipped      jsonb not null,
  startups     int not null,
  open_jobs    int not null,
  new_jobs     int not null default 0,
  closed_jobs  int not null default 0
);

create table if not exists startups (
  id           text primary key,            -- normalised name, e.g. "charta health" -> "chartahealth"
  name         text not null,
  about        text,
  place        text,
  country      text not null check (country in ('US', 'CA')),
  website      text,
  founders     jsonb not null default '[]',
  team         int,
  yc_batch     text,
  yc_slug      text,
  board        text,
  careers      text,
  matched_by   text,
  techy        boolean not null,
  tier         text not null check (tier in ('apply', 'pitch', 'early')),
  score        int not null,
  total_jobs   int not null,
  counts       jsonb not null,
  first_seen   timestamptz not null,
  last_run     bigint not null references runs(id)
);

create table if not exists rounds (
  id           bigint generated always as identity primary key,
  startup_id   text not null references startups(id) on delete cascade,
  amount_usd   bigint,
  amount       text,                        -- as announced, e.g. "C$6.5M"
  stage        text,
  announced_at timestamptz not null,
  sources      jsonb not null
);

create table if not exists jobs (
  url          text primary key,
  startup_id   text not null references startups(id) on delete cascade,
  title        text not null,
  location     text,
  remote       boolean not null default false,
  level        text not null check (level in ('intern', 'junior', 'possible', 'experienced')),
  software     boolean not null,
  years        int,
  pay          text,
  visa         text,
  age          text,                        -- YC gives only "5 months", not a date
  posted_at    timestamptz,
  first_seen   timestamptz not null,
  last_seen    timestamptz not null,
  closed_at    timestamptz,                 -- set once a job has been gone for over a day
  last_run     bigint not null references runs(id)
);

-- One row per browser per month. No names, addresses or IPs: just a scrambled random number.
create table if not exists visitors (
  month        text not null,               -- e.g. "2026-12"
  visitor      text not null,
  primary key (month, visitor)
);

create index if not exists rounds_startup on rounds (startup_id, announced_at desc);
create index if not exists startups_run on startups (last_run);
create index if not exists jobs_startup on jobs (startup_id);
create index if not exists jobs_run on jobs (last_run);
create index if not exists jobs_open on jobs (first_seen desc) where closed_at is null;

-- Supabase exposes tables through a public web API. With row level security on and no policies,
-- that API returns nothing; only the database password can read or write.
alter table runs enable row level security;
alter table startups enable row level security;
alter table rounds enable row level security;
alter table jobs enable row level security;
alter table visitors enable row level security;
