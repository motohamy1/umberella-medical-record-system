# Umbrella Clinic Platform (v2)

A **digital clinic manager for Egypt** — specialty-agnostic, multi-branch, multi-provider, bilingual (Arabic RTL / English LTR), and built for real-time clinic operations.

## Tech Stack
- **Framework:** Next.js 16 (App Router) + TypeScript (strict) + Tailwind CSS v4
- **Database:** Neon Postgres + Drizzle ORM + Row Level Security (RLS)
- **Auth:** Neon Auth (Managed Better Auth — staff only, Email/Password + Google)
- **Object Storage:** Cloudflare R2 (S3-compatible private storage with presigned URLs)
- **AI:** Google Gemini 2.5 Flash (`@google/genai`)
- **Testing & CI:** Vitest (unit), Playwright (E2E/visual), GitHub Actions

## Local Development

```bash
npm install
npm run tokens:generate
npm run db:migrate
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Quality Checks

```bash
npm run lint   # tokens + guards + ESLint + TypeScript check
npm run test   # Vitest unit tests
npm run build  # Production build
```

## Documentation
- [AGENT_BRIEF.md](./AGENT_BRIEF.md) — v2 product direction & milestones
- [docs/AUDIT.md](./docs/AUDIT.md) — Phase 0 codebase audit
- [docs/STACK.md](./docs/STACK.md) — Stack decisions & milestone plan
- [PROJECT_REFERENCE.md](./PROJECT_REFERENCE.md) — Current architecture reference
