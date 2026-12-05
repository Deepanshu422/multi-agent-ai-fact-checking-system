import asyncio
from typing import Any
import httpx
from langchain_core.tools import tool
from pydantic import BaseModel, Field
from fact_checker.config import get_settings

SERPER_SEARCH_URL = "https://google.serper.dev/search"

class SearchHit(BaseModel):
    """Normalized representation of a single web search result."""

    title : str
    url: str
    snippet: str
    date: str = ""

def _mock_search(query: str, num_results: int = 3) -> list[SearchHit]:
    """
    Deterministic offline fallback used when SERPER_API_KEY is unset.
    Allows CI tests and local demos to run without external network calls.
    """

    return [
        SearchHit(
            title=f"[MOCK] Official Statistical Record for: {query[:60]}",
            url="https://example.org/official-report",
            snippet=(
                f"Simulated primary source evidence examining '{query}'. "
                "Configure SERPER_API_KEY in .env to fetch live Google Search results."
            ),
            date="2026-01-15",
        )
    ][:num_results]

async def search_web(query: str, num_results: int = 5) -> list[SearchHit]:
    """
    Execute an asynchronous Google Search via Serper.dev and return pruned SearchHit objects.
    Falls back cleanly to _mock_search() if SERPER_API_KEY is not configured.
    """

    settings = get_settings()
    if not settings.serper_api_key:
        return _mock_search(query=query, num_results=num_results)

    headers = {
        "X-API-KEY": settings.serper_api_key,
        "Content-Type": "application/json",
    }
    payload: dict[str, Any] = {
        "q": query,
        "num": num_results,
    }

    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            response = await client.post(SERPER_SEARCH_URL, headers=headers, json=payload)
            response.raise_for_status()
            data = response.json()
    except httpx.RequestError as exc:
        # Return an explicit diagnostic hit instead of crashing the parallel graph superstep
        return [
            SearchHit(
                title="Search Provider Temporarily Unavailable",
                url="https://google.serper.dev",
                snippet=f"HTTP error while querying '{query}': {exc}",
            )
        ]
    hits: list[SearchHit] = []

    # Include answer box / knowledge graph snippet if Google returned a direct fact
    answer_box = data.get("answerBox")

    if isinstance(answer_box, dict):
        ab_snippet = answer_box.get("snippet") or answer_box.get("answer") or ""
        if ab_snippet:
            hits.append(
                SearchHit(
                    title=answer_box.get("title", "Direct Knowledge Panel"),
                    url=answer_box.get("link", "https://www.google.com"),
                    snippet=str(ab_snippet)[:400],
                )
            )

    # Extract top organic search results
    for item in data.get("organic", [])[:num_results]:
        hits.append(
            SearchHit(
                title=item.get("title", "Untitled Source"),
                url=item.get("link", ""),
                snippet=item.get("snippet", "")[:400],
                date=item.get("date", ""),
            )
        )

    return hits[:num_results]

async def run_parallel_searches(queries: list[str], num_results: int = 4) -> str:
    """
    Run multiple search queries concurrently and format them into a compact,
    citation-ready evidence digest for LLM consumption.
    """

    results_per_query = await asyncio.gather(
        *(search_web(q, num_results=num_results) for q in queries)
    )

    seen_urls: set[str] = set()
    formatted_blocks: list[str] = []
    source_idx = 1

    for query, hits in zip(queries, results_per_query):
        for hit in hits:
            # Deduplicate identical URLs returned across overlapping queries
            if hit.url in seen_urls:
                continue
            seen_urls.add(hit.url)

            date_tag = f" ({hit.date})" if hit.date else ""
            formatted_blocks.append(
                f"[Source {source_idx}] {hit.title}{date_tag}\n"
                f"URL: {hit.url}\n"
                f"Query: {query}\n"
                f"Evidence: {hit.snippet}"
            )
            source_idx += 1

    if not formatted_blocks:
        return "No external search results found for the issued queries."

    return "\n\n---\n\n".join(formatted_blocks)

class WebSearchInput(BaseModel):
    query: str = Field(..., description="Targeted search query to verify a factual claim.")
    num_results: int = Field(default=5, ge=1, le=10, description="Number of results to retrieve per query")


@tool("web_search", args_schema=WebSearchInput)
async def web_search_tool(query: str, num_results: int = 5) -> str:
    """
    Search the live web for primary sources, statistics, and fact-checks related to a query.
    """
    return await run_parallel_searches([query], num_results=num_results)






 
