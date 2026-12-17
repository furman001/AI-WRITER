from fastapi import APIRouter

from app.api.v1 import ai, documents, files, folders, health, images, me, research, workspace

api_v1_router = APIRouter()
api_v1_router.include_router(health.router)
api_v1_router.include_router(workspace.router)
api_v1_router.include_router(me.router)
api_v1_router.include_router(documents.router)
api_v1_router.include_router(folders.router)
api_v1_router.include_router(ai.router)
api_v1_router.include_router(files.router)
api_v1_router.include_router(images.router)
api_v1_router.include_router(research.router)
