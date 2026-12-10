from fastapi import APIRouter

from app.api.v1 import health, me, workspace

api_v1_router = APIRouter()
api_v1_router.include_router(health.router)
api_v1_router.include_router(workspace.router)
api_v1_router.include_router(me.router)
