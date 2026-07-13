# CLAUDE.md

Guidance for AI assistants (Claude Code and others) working in this repository.

## What this project is

**PropAfterCare** is a B2B2C SaaS platform that supports real-estate buyers from
the notary signing (`Notartermin`) through moving in (`Einzug`). The pitch: every
notary appointment turns into four Google reviews — the buyer feels cared for, the
broker (`Makler`) harvests reviews and follow-up business.

- **Pilot market:** Paderborn, summer 2026.
- **Current stage:** UI scaffold + mock data. There is **no live backend yet** —
  Supabase and the CRM webhooks are scaffolded but not wired up. State lives in
  `localStorage` and cookies. Treat this as a **demo / prototype**, not production.
- **Primary language of the product and codebase comments is German.** UI strings,
  domain terms, commit messages, and inline comments are German. Keep it that way —
  do not translate existing German content to English.

## Tech stack

- **Next.js 14** (App Router) + **React 18** + **TypeScript** (strict mode)
- **Tailwind CSS** (custom `brand` / `ink` palette in `tailwind.config.ts`)
- **next-intl** for i18n — MVP ships **German only** (`de`); TR/AR/RU infrastructure
  is prepared (routing, RTL) but translation files are not written yet
- **Supabase** (`@supabase/ssr`, `@supabase/supabase-js`) — auth/DB, scaffolded only
- **Anthropic Claude API** (`@anthropic-ai/sdk`) — AI assistant with guardrails
- **jspdf** — client-side PDF generation for form receipts

## Commands

```bash
npm install            # install deps (required first — fresh clones have no node_modules)
npm run dev            # dev server → http://localhost:3000 (redirects to /de)
npm run build          # production build
npm run start          # serve production build
npm run lint           # next lint (eslint-config-next / core-web-vitals)
npm run typecheck      # tsc --noEmit — run this before committing
```

**Before committing any code change, run `npm run typecheck` and `npm run lint`.**
(A `tsc` run against a repo without `node_modules` will report spurious
"Cannot find module 'next/link'" errors — install deps first.)

There is **no test suite** in this repo. "Verification" means a clean typecheck,
a clean lint, and a successful `npm run build`.

## Environment variables

Copy `.env.example` → `.env.local`. All keys are **optional in the MVP** — the app
degrades gracefully without them:

- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
  — Supabase (EU/Frankfurt region for GDPR). `isSupabaseConfigured()` gates usage.
- `ANTHROPIC_API_KEY` — without it, `/api/chat` returns canned demo answers
  (`mode: 'demo'`); with it, real Claude responses (`mode: 'live'`), falling back to
  demo answers on error (`mode: 'fallback'`).
- `NEXT_PUBLIC_APP_URL`

## Repository layout

```
src/
├── app/
│   ├── [locale]/          Localized App Router pages (see routes below)
│   │   ├── layout.tsx      Wraps children in NextIntlClientProvider + <DemoReset/>
│   │   ├── page.tsx        Marketing landing
│   │   ├── welcome/ onboarding/ dashboard/ documents/ chat/ profile/ my-forms/
│   │   └── broker/         Broker cockpit: /, reputation/, curators/
│   ├── api/                Route handlers (runtime = 'nodejs')
│   │   ├── chat/           Claude chat with guardrails + demo fallback
│   │   ├── submissions/    Persist form submissions (server-side store)
│   │   ├── active-buyer/   Sets the pac-active-buyer cookie
│   │   └── lookup/         address/ + place/ — Nominatim/OpenPLZ proxies
│   ├── layout.tsx          Minimal root layout (just returns children)
│   ├── globals.css         Tailwind entry + global styles
│   └── icon.svg
├── components/            React components (BrokerHeader, MilestoneCard, ...)
│   └── icons.tsx           Inline Lucide-style SVG icons (NO emoji in UI)
├── i18n/
│   ├── config.ts           locales, defaultLocale, RTL helpers
│   ├── request.ts          next-intl request config
│   └── locales/de.json     German UI strings (single source of copy)
├── lib/
│   ├── mockData.ts         Mock brokers + buyers (Julia/others)
│   ├── milestones.ts       milestoneCatalog + buildMilestonesFor()/progressFor()
│   ├── documents.ts        formCatalog — the 17 Paderborn forms
│   ├── *Store.ts           localStorage-backed client state (see pattern below)
│   ├── activeBuyer.ts      Server-side active-buyer resolution via cookie
│   ├── chatSystem.ts       System prompt + keyword demo answers
│   ├── datasources/        Address/place lookup: client / server / mock / types
│   ├── submissions/server.ts  Server-side submission store
│   ├── pdf.ts / format.ts / cn.ts / supabase.ts
├── middleware.ts          next-intl locale routing (excludes /api, static, etc.)
└── types/index.ts         Core domain models — start here to understand the data

docs/                      Concept briefings (German). briefing-v1.1.md is canonical.
public/                    Logos, founder.jpg, promo.html
scripts/build_pitch.py     Generates PropAfterCare-Pitch.pptx (python-pptx)
```

## Core domain model (`src/types/index.ts`)

Read this file first. Key entities:

- **`PropertyType`** = `'ownUse' | 'investment-self' | 'investment-managed'` —
  the three buyer profiles that drive which milestones and forms are shown.
- **`Buyer`** — profile, address, `moveInDate`, `milestones`, `profileCompleteness`,
  `aiChatUsed` (a reputation-trigger input), `brokerId`.
- **`Broker`** — white-label data (`brandColor`, `photoUrl`), `googleReviewUrl`,
  `reviews` metrics, `curatorPoints` (the 3/6/9 co-curator incentive program).
- **`Milestone`** — 13 milestones across 4 `Phase`s, `status`, `forPropertyType`
  filter, `isCriticalDeadline` flag. Built per-buyer by `buildMilestonesFor()`.
- **`FormEntry`** — a bureaucratic form with a **`sourceType`**:
  - `inhouse` — PropAfterCare-owned form
  - `external_link` — deep-link to an external portal (`externalUrl`)
  - `communal_pdf` — municipal PDF
  Plus lifecycle (`status`), `region` (`paderborn` | `nationwide`),
  `submissionMethod`, prefill fields, cost/time/consequence metadata.

## Key conventions

- **Import alias:** use `@/*` → `src/*` (configured in `tsconfig.json`). Never use
  long relative `../../` chains.
- **German everywhere in product surface:** UI copy lives in `src/i18n/locales/de.json`,
  not hardcoded in components. Comments and commit messages are German.
- **No emoji in the UI.** Icons come from `src/components/icons.tsx` (inline
  Lucide-style SVG). A past refactor deliberately removed all emoji — don't reintroduce.
- **Tailwind palette:** use the custom `brand-*` (blue) and `ink` / `ink-soft` /
  `ink-muted` colors and the `shadow-card` utility rather than ad-hoc hex values.
- **Client state via localStorage stores** (`*Store.ts`): all keys are namespaced
  `pac:*` and per-buyer (`pac:<store>:<buyerId>:v1`). Stores are SSR-safe
  (`typeof window === 'undefined'` guards) and swallow quota/parse errors silently.
  `<DemoReset/>` clears every `pac:*` key + cookies. Follow this pattern (namespacing,
  versioned key suffix `:v1`, legacy migration) when adding new client state.
- **Active buyer:** selected buyer is stored in the `pac-active-buyer` cookie.
  Server code reads it via `getActiveBuyer()` (`lib/activeBuyer.ts`); client code
  reads the cookie directly. Falls back to the default mock buyer.
- **API route handlers:** set `export const runtime = 'nodejs'` (and
  `dynamic = 'force-dynamic'` where needed). Parse bodies defensively
  (`await request.json().catch(() => null)`), validate/allow-list inputs, and cap
  string lengths (see `submissions/route.ts` `sanitizeData`).
- **External lookups** (`lib/datasources/server.ts`) always wrap fetches in a timeout,
  send a descriptive `User-Agent`, and fall back to mock data — returning a
  `LookupMeta` with `origin: 'live' | 'cached' | 'mock'`. Preserve this graceful-degradation
  contract.
- **AI chat guardrails:** the system prompt (`lib/chatSystem.ts`) enforces German
  Du-form, ≤4–6 sentences, Paderborn specifics, and **no legal/tax advice**. Keep
  these constraints if you touch the prompt. The chat model is currently pinned in
  `src/app/api/chat/route.ts` — update it there if the model needs changing.

## Routes

`/` redirects to `/de` (middleware). Buyer flow: `welcome → onboarding → dashboard →
documents → documents/[docId] → chat → my-forms → profile`. Broker flow: `broker`,
`broker/reputation`, `broker/curators`.

## Further reading

- `README.md` — quick start + route table (German).
- `docs/briefing-v1.1.md` — canonical concept briefing (profiles, source types,
  the 17 Paderborn forms, reputation triggers, incentive system).
- `docs/briefing-handoff.md`, `docs/analyst-workflows.md` — session hand-off notes.

## Git workflow

- Commit messages follow **Conventional Commits** in German-friendly style, e.g.
  `feat(landing): ...`, `docs: ...`, `refactor(ui): ...`, `chore(demo): ...`.
- Do not create a pull request unless explicitly asked.
