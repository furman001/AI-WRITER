import httpx

from app import __version__


async def test_overview_describes_planned_features(client: httpx.AsyncClient) -> None:
    response = await client.get("/api/v1/workspace/overview")

    assert response.status_code == 200
    data = response.json()["data"]
    assert data["app_name"] == "AI Writer"
    assert data["version"] == __version__
    assert data["environment"] == "test"
    assert data["api_version"] == "v1"
    keys = [feature["key"] for feature in data["features"]]
    assert keys == ["documents", "ai_writing", "editor", "files", "research", "export"]
    available = {feature["key"] for feature in data["features"] if feature["available"]}
    assert available == {"documents"}
