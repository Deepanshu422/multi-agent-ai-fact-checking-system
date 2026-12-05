# Multi-Agent AI Fact-Checking System

![Python](https://img.shields.io/badge/Python-3.11+-3776AB?style=for-the-badge&logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?style=for-the-badge&logo=fastapi&logoColor=white)
![LangGraph](https://img.shields.io/badge/LangGraph-1C3C3C?style=for-the-badge&logo=langchain&logoColor=white)
![Pydantic](https://img.shields.io/badge/Pydantic_v2-E92063?style=for-the-badge&logo=pydantic&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL_16-4169E1?style=for-the-badge&logo=postgresql&logoColor=white)
![Google Gemini](https://img.shields.io/badge/Gemini-8E75B2?style=for-the-badge&logo=googlegemini&logoColor=white)
![Groq](https://img.shields.io/badge/Groq-F55036?style=for-the-badge&logo=groq&logoColor=white)
![React](https://img.shields.io/badge/React_19-61DAFB?style=for-the-badge&logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-646CFF?style=for-the-badge&logo=vite&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-2496ED?style=for-the-badge&logo=docker&logoColor=white)

A stateful, human-in-the-loop (HITL) fact-checking engine that verifies claims by running **two AI researchers in parallel** (a **Proponent** and a **Skeptic**), having an impartial **Judge** weigh the evidence, looping for deeper searches if anything is missing, and pausing for **human editorial review** when confidence is low.

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Agent Orchestration** | LangGraph, LangChain Core, LangChain MCP Adapters |
| **LLMs & Web Search** | Groq (`langchain-groq`), Google Gemini (`langchain-google-genai`), Serper API |
| **Backend & Streaming** | Python 3.11+, FastAPI, Uvicorn, Server-Sent Events (`sse-starlette`), Pydantic v2 |
| **Database & Checkpointing** | PostgreSQL 16 (Docker or Supabase), `langgraph-checkpoint-postgres`, Psycopg 3 |
| **Frontend** | React 19, TypeScript, Vite, Tailwind CSS, Lucide Icons |
| **Tooling & Testing** | `ruff`, `pytest`, `pytest-asyncio`, TypeScript (`tsc`) |

---

## How the System Works (Step-by-Step Flow)

```text
                       ┌──────────────────┐
                       │      START       │
                       └────────┬─────────┘
                 ┌──────────────┴──────────────┐
                 ▼                             ▼
        ┌─────────────────┐           ┌─────────────────┐
        │ proponent_node  │           │  skeptic_node   │  (Parallel Superstep)
        └────────┬────────┘           └────────┬────────┘
                 └──────────────┬──────────────┘
                                ▼
                       ┌─────────────────┐
                       │   judge_node    │
                       └────────┬────────┘
                                │
                  ┌─────────────┼─────────────┐
                  │ (Loop)      │ (HITL)      │ (Pass)
                  ▼             ▼             ▼
        ┌─────────────────┐  [PAUSE]   ┌─────────────────┐
        │ refine_queries  │     │      │ format_report   │
        └────────┬────────┘     ▼      └────────┬────────┘
                 │      ┌──────────────┐        │
                 │      │ human_review │        │
                 │      └──────┬───────┘        │
                 │             └───────┬────────┘
                 │                     ▼
                 │             ┌───────────────┐
                 │             │      END      │
                 │             └───────────────┘
                 └───(Loops back to Proponent & Skeptic)
```

### Project Walkthrough

1. **Submit a Claim (`START`)**  
   You enter a claim (e.g., *"Global solar capacity doubled in 2024"*) and choose how many search rounds (`max_iterations`) the system is allowed to run.

2. **Parallel Investigation (`proponent_node` + `skeptic_node`)**  
   Both agents run **at the same time** on the same claim:
   - **Proponent** searches for credible primary sources that **support** the claim.
   - **Skeptic** searches for counter-evidence, missing context, or flaws that **challenge** the claim.

3. **Impartial Evaluation (`judge_node`)**  
   The Judge reads both sides' notes and outputs a structured evaluation (`JudgeEvaluation`):
   - A **verdict** (`VERIFIED_TRUE`, `MOSTLY_TRUE`, `MISLEADING_CONTEXT`, `VERIFIED_FALSE`, or `UNVERIFIABLE`)
   - A **confidence score** (`0.0` to `1.0`)
   - Whether the collected evidence is sufficient, and if not, a targeted follow-up query.

4. **Three Possible Paths After the Judge**
   - **`(Loop)` → `refine_queries`:** If critical data is missing and iterations remain, the graph refines the search focus and loops back to the Proponent and Skeptic for another round.
   - **`(HITL)` → `[PAUSE]` → `human_review`:** If the Judge's confidence is below the threshold (default `0.75`), LangGraph triggers an `interrupt()`. The run pauses and saves its state to PostgreSQL until a human editor reviews the evidence in the UI and approves or overrides it via `POST /resume`.
   - **`(Pass)` → `format_report`:** If confidence is high enough (or after human review), the system generates the final auditable dossier and finishes (`END`).

---

## Verdict Labels

| Verdict | Meaning |
| :--- | :--- |
| `VERIFIED_TRUE` | Strong primary proof confirms the claim. |
| `MOSTLY_TRUE` | Core claim is accurate, with minor caveats or missing details. |
| `MISLEADING_CONTEXT` | Technically true facts presented in a misleading way. |
| `VERIFIED_FALSE` | Reliable evidence directly disproves the claim. |
| `UNVERIFIABLE` | Not enough credible evidence exists to confirm or deny. |

---

## Project Structure

```text
multi-agent-ai-fact-checking-system/
├── AGENTS.md                        # Engineering standards & PR review rules
├── docker-compose.yml               # Local PostgreSQL 16 for LangGraph checkpoints
├── backend/
│   ├── pyproject.toml               # Python dependencies & dev tools
│   ├── .env.example                 # Environment variable template
│   └── src/fact_checker/
│       ├── config.py                # Typed settings (Pydantic BaseSettings)
│       ├── state.py                 # LangGraph state, reducers & Judge schema
│       ├── tools.py                 # Web search & MCP tool adapters (I/O layer)
│       ├── nodes.py                 # Graph node functions & HITL interrupt()
│       ├── graph.py                 # StateGraph wiring & Postgres checkpointer
│       ├── api.py                   # FastAPI server (SSE stream + /resume)
│       └── cli_demo.py              # Terminal runner without HTTP
└── frontend/
    ├── package.json                 # React 19, Vite, Tailwind CSS, Lucide icons
    ├── tsconfig.json
    ├── vite.config.ts
    └── src/
        ├── types/factCheck.ts       # TypeScript types matching backend state.py
        ├── api/client.ts            # SSE consumer & POST /resume client
        ├── components/
        │   ├── ClaimForm.tsx        # Claim input & max_iterations selector
        │   ├── ExecutionTrace.tsx   # Live Proponent vs. Skeptic round cards
        │   ├── HitlReviewModal.tsx  # Human sign-off / override modal on pause
        │   └── VerdictDossier.tsx   # Final report card with confidence & audit badge
        └── App.tsx                  # Main dashboard & thread history
```

---

## What You Need to Run This Project

### 1. Prerequisites
- **Python 3.11+**
- **Node.js 18+** (and `npm`)
- **PostgreSQL 16** (either locally via Docker Compose or a hosted Postgres URI such as Supabase)
- **API Keys:**
  - At least one LLM key: `GROQ_API_KEY` or `GEMINI_API_KEY`
  - Web search key: `SERPER_API_KEY` (for live web evidence)

### 2. Environment Setup (`backend/.env`)
Create `backend/.env` (never commit this file) with the required settings from `backend/src/fact_checker/config.py`:

```env
# At least one LLM provider key is required
GROQ_API_KEY=your_groq_api_key
GEMINI_API_KEY=your_gemini_api_key

# Web search provider
SERPER_API_KEY=your_serper_api_key

# PostgreSQL connection string (local Docker or Supabase)
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/fact_checker
```

### 3. Install & Run

**Start PostgreSQL (if using Docker):**
```bash
docker compose up -d
```

**Backend:**
```bash
cd backend
python -m venv .venv
source .venv/bin/activate
pip install -e ".[dev]"
uvicorn fact_checker.api:app --reload
```

**Frontend:**
```bash
cd frontend
npm install
npm run dev
```

---

## Quality Checks

Run these before opening a Pull Request (see [`AGENTS.md`](file:///home/deepanshu/Downloads/2/multi-agent-ai-fact-checking-system/AGENTS.md) for full standards):

```bash
# Backend lint & tests
cd backend && .venv/bin/ruff check src
cd backend && .venv/bin/pytest

# Frontend typecheck & production build
cd frontend && npx tsc --noEmit
cd frontend && npm run build
```
