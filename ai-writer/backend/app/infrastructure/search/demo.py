"""A fake search provider: lets you try the Research panel without a key; keeps tests offline."""

from app.infrastructure.search.base import SearchHit


class DemoSearchProvider:
    name = "demo"

    async def search(self, query: str, *, count: int) -> list[SearchHit]:
        shown = " ".join(query.split())[:60]
        hits = [
            SearchHit(
                title=f"Demo result {number} for {shown}",
                url=f"https://example.com/demo/{number}",
                snippet=f"This is a demo snippet number {number}. No real search was made.",
                site="example.com",
            )
            for number in range(1, 4)
        ]
        return hits[:count]
