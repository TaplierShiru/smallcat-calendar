from fastapi import APIRouter

from app.api import attachments, auth, calendars, events, invitations, notes, users

api_router = APIRouter()
api_router.include_router(auth.router)
api_router.include_router(users.router)
api_router.include_router(calendars.router)
api_router.include_router(invitations.router)
api_router.include_router(events.router)
api_router.include_router(notes.router)
api_router.include_router(attachments.router)
