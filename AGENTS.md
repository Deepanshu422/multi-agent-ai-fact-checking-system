# AGENTS.md — Production Engineering & PR Review Guide

This file guides AI coding agents (Antigravity, OpenAI Codex, Claude Code, Cursor) during **local development** and **GitHub Pull Request reviews** for `multi-agent-ai-fact-checking-system`.

---

## 1. Project Overview & Architecture

A stateful, cyclic multi-agent fact-checking system built with **LangGraph**, **FastAPI**, **PostgreSQL**, and **React 19 + TypeScript**.

### Directory & Responsibility Boundaries

- `docker-compose.yml`: Local PostgreSQL 16 service for durable LangGraph checkpoints.
- `backend/` (Python 3.11+, managed via `backend/.venv`):
  - `src/fact_checker/config.py`: Typed configuration via `pydantic_settings.BaseSettings` (single source of truth for env vars).
  - `src/fact_checker/state.py`: LangGraph `TypedDict` state, `Annotated` reducers, `Literal` types, and Pydantic v2 schemas (`JudgeEvaluation`, etc.).
  - `src/fact_checker/tools.py`: Isolated I/O layer (web search, MCP tool adapters). All external HTTP/MCP calls, retries, and timeouts live here.
  - `src/fact_checker/nodes.py`: Pure graph node functions and HITL `interrupt()` node. Must **not** read `os.environ` directly or open raw DB connections.
  - `src/fact_checker/graph.py`: `StateGraph` wiring, conditional routing logic, and Postgres/Memory checkpointer setup.
  - `src/fact_checker/api.py`: FastAPI app, SSE streaming endpoint, and HITL `/resume` endpoint.
  - `src/fact_checker/cli_demo.py`: Standalone terminal runner for testing the graph without HTTP.
- `frontend/` (React 19, TypeScript, Vite, Tailwind CSS, Lucide icons):
  - `src/types/factCheck.ts`: Strict TypeScript interfaces mirroring backend `state.py` and API contracts.
  - `src/api/client.ts`: SSE stream consumer and `POST /resume` client with runtime error handling.
  - `src/components/`: UI components (`ClaimForm.tsx`, `ExecutionTrace.tsx`, `HitlReviewModal.tsx`, `VerdictDossier.tsx`) and `src/App.tsx`.

### Verification Commands

- **Backend Python**: `backend/.venv/bin/python`
- **Backend Lint & Tests**:
  - `cd backend && .venv/bin/ruff check src`
  - `cd backend && .venv/bin/pytest`
- **Frontend Typecheck & Build**:
  - `cd frontend && npx tsc --noEmit`
  - `cd frontend && npm run build`

---

## 2. Non-Negotiable Production Standards

All generated code and every Pull Request must meet production-grade engineering standards.

### A. Security & Secrets Hygiene (ZERO TOLERANCE)
- **Never expose API keys, tokens, DB credentials, or internal secrets** in source code, logs, error responses, git history, or client bundles.
- Never commit `.env`. Keep only placeholder values in `backend/.env.example`.
- Never prefix secret keys with `VITE_` in the frontend—anything in `frontend/` is public in the browser bundle.
- Never read secrets ad-hoc with `os.getenv()` across modules; inject settings from `config.py`.
- Never return raw stack traces, SQL strings, or internal exception details to HTTP/SSE clients—log them server-side and return safe, structured error messages.

### B. TypeScript & React Standards (`frontend/`)
- **NEVER use `any`** anywhere (function parameters, return types, state, refs, type assertions `as any`, `Record<string, any>`, or `catch (err: any)`).
- **Error handling (`catch` blocks)**:
  - Always type caught errors as `unknown`: `catch (error: unknown)`.
  - Narrow explicitly and build clear, actionable error messages (e.g., `const message = error instanceof Error ? error.message : "Unexpected error while streaming fact-check updates";`).
  - Never silently swallow errors (`catch {}`) or log meaningless strings without context.
- **Strict manual types & schema parity**:
  - Define complete, explicit `interface` / `type` definitions in `src/types/factCheck.ts` matching `backend/src/fact_checker/state.py` and `api.py`.
  - Treat external JSON / SSE payloads as `unknown` at the boundary and validate/narrow them before use instead of casting blindly.
- **React & Lifecycle Hygiene**:
  - Clean up `EventSource`, `AbortController`, timers, and subscriptions inside `useEffect` cleanup functions to prevent memory leaks and stale-state updates.
  - Keep components focused and small; extract reusable logic into hooks or `src/api/` utilities.

### C. Python & FastAPI / LangGraph Standards (`backend/`)
- **Strict Typing**:
  - Annotate all function parameters and return types (`-> None`, `-> dict[str, Any]` only if unavoidable; prefer `TypedDict`, `BaseModel`, `Literal`, `Protocol`, or `Sequence`).
  - Avoid `Any` whenever a concrete type, `object`, `TypeVar`, `TypedDict`, or Pydantic `BaseModel` can model the structure.
- **Pydantic v2 Validation**:
  - Use `pydantic.BaseModel` with `Field(...)` constraints (`ge`, `le`, `min_length`, etc.) for all API payloads, LLM structured outputs, and config (`BaseSettings`).
- **Production Error Handling**:
  - Never use bare `except:` or broad `except Exception:` that hides failures.
  - Catch specific exceptions (`ValueError`, `ValidationError`, `TimeoutError`, `httpx.HTTPError`, `psycopg.Error`), preserve tracebacks (`raise ... from err` or `logger.exception(...)`), and surface clear, contextual error messages.
  - Always set explicit timeouts on external HTTP, LLM, and MCP calls.
- **Async & Resource Safety**:
  - Never block the FastAPI/asyncio event loop with synchronous network/DB I/O (`requests`, blocking `time.sleep`, sync `psycopg` inside `async def`).
  - Manage database pools and checkpointers via FastAPI lifespan context managers (`asynccontextmanager`).
- **Contract Sync**:
  - Any change to `VerdictLabel`, `JudgeEvaluation`, `FactCheckState`, or API response shapes in `backend/` must be reflected in `frontend/src/types/factCheck.ts`.

### D. Code Quality & Maintainability (All Languages)
- **No Code Duplication (DRY)**: Do not copy-paste logic across components, nodes, or handlers. Extract shared helpers, constants, mappings, or hooks.
- **Single Responsibility & Shallow Nesting**: Keep functions concise with early returns rather than deeply nested `if/else` chains.
- **Deterministic & Auditable State**: Never mutate LangGraph input state in place; return partial state updates cleanly so checkpointer snapshots remain consistent.

---

## 3. PR Review Protocol (For GitHub & Local Reviews)

When asked to review a PR, diff, or file, act as a **strict, production-level Senior Staff Engineer**.

### Review Rules
1. **Check every changed line** against Section 2 (Security, TypeScript strictness, Python best practices, Error Handling, DRY, Contract Sync, Performance/Async safety).
2. **Be honest and proportionate**:
   - If the code genuinely meets production standards, **explicitly say it looks good**—do not invent fake nitpicks just to look thorough.
   - If something is wrong or risky, **be specific and thorough**.
3. **Never give vague feedback** like *"improve error handling"* or *"avoid any"*. Always cite the **exact file and line number(s)**, explain **what is happening on that line**, **why it breaks in production**, and **show the exact replacement code**.

### Required PR Review Output Format

1. **Verdict**: `APPROVE` | `REQUEST CHANGES` | `APPROVE WITH NITS`
2. **Summary**: 2–3 sentences on overall production readiness and what was done well.
3. **Findings** (omit or write *"None — all checks look production-ready."* if clean):
   For each issue, use this structure:
   - **`[BLOCKER | HIGH | MEDIUM | NIT]` `<file_path>:<line_number(s)>` — <Short Title>**
     - **What is happening**: Exact explanation of the code on those lines.
     - **Why it matters in production**: Security risk, runtime crash, type unsafety, race condition, maintenance cost, etc.
     - **Suggested fix**: Concrete, copy-pasteable production-grade code snippet.
4. **Verification Checklist**:
   - [ ] No exposed secrets, API keys, or `.env` leaks
   - [ ] No `any` in TypeScript; `catch (err: unknown)` with proper narrowing & clear error messages
   - [ ] Full Python type annotations, Pydantic validation, specific exception handling, and timeouts
   - [ ] No duplicated logic across files
   - [ ] Backend `state.py` / API schemas match `frontend/src/types/factCheck.ts`
