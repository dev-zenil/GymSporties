from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.exc import IntegrityError

from app.api import admin, auth, catalogue, customer_portal, inventory, pos
from app.core.config import get_settings

settings = get_settings()

app = FastAPI(
    title="Gym Sporties API",
    version="1.0.0",
    description="Unified retail operations platform for Gym Sporties (Storefront, POS, Admin)",
)


@app.exception_handler(IntegrityError)
def handle_integrity_error(_request: Request, _exc: IntegrityError):
    return JSONResponse(
        status_code=409,
        content={"detail": "A record with this unique identifier already exists or violates a reference constraint."},
    )

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
def health_check():
    return {"status": "ok", "app": settings.APP_NAME, "environment": settings.ENVIRONMENT}


app.include_router(auth.router)
app.include_router(catalogue.router)
app.include_router(customer_portal.router)
app.include_router(pos.router)
app.include_router(inventory.router)
app.include_router(admin.router)
