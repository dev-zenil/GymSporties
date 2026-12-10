from datetime import UTC, datetime
from dataclasses import dataclass
import uuid

from fastapi import Cookie, Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.permissions import OWNER_ONLY_PERMISSIONS
from app.core.security import decode_token
from app.models.core import AuthSession, Permission, RolePermission, User, UserRole
from app.models.customer import Customer

bearer_scheme = HTTPBearer(auto_error=False)


@dataclass
class StaffPrincipal:
    user: User
    permissions: set[str]
    session_jti: str


@dataclass
class CustomerPrincipal:
    customer: Customer
    session_jti: str


def _extract_token(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None,
    cookie_name: str,
) -> str | None:
    if credentials and credentials.credentials:
        return credentials.credentials
    return request.cookies.get(cookie_name)


def get_staff_principal(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> StaffPrincipal:
    token = _extract_token(request, credentials, "gs_staff_token")
    if not token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Staff authentication required")

    try:
        payload = decode_token(token)
    except Exception:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired token")

    if payload.get("type") != "STAFF":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Staff token required")

    jti = payload.get("jti")
    now = datetime.now(UTC)
    session_row = db.scalar(
        select(AuthSession).where(
            AuthSession.jti == jti,
            AuthSession.actor_type == "STAFF",
            AuthSession.revoked_at.is_(None),
            AuthSession.expires_at > now,
        )
    )
    if not session_row or not session_row.user_id:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session expired or revoked")

    user = db.get(User, session_row.user_id)
    if not user or not user.is_active:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Staff account inactive")

    if user.mfa_enabled and not session_row.mfa_verified:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="MFA verification required")

    perm_rows = db.scalars(
        select(Permission.key)
        .join(RolePermission, RolePermission.permission_id == Permission.id)
        .join(UserRole, UserRole.role_id == RolePermission.role_id)
        .where(UserRole.user_id == user.id)
    ).all()
    perms = set(perm_rows)
    if user.is_owner:
        # Owner holds full permissions including owner-only controls
        from app.core.permissions import STAFF_PERMISSIONS
        perms.update(k for k, _, _ in STAFF_PERMISSIONS)
    else:
        # Hard invariant: non-owners never hold owner-only permissions
        perms -= OWNER_ONLY_PERMISSIONS

    return StaffPrincipal(user=user, permissions=perms, session_jti=jti)


def require_permission(*required_keys: str):
    def _dep(principal: StaffPrincipal = Depends(get_staff_principal)) -> StaffPrincipal:
        for key in required_keys:
            if key in OWNER_ONLY_PERMISSIONS and not principal.user.is_owner:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail=f"Owner role required for {key}",
                )
            if key not in principal.permissions:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail=f"Missing permission: {key}",
                )
        return principal

    return _dep


def require_any_permission(*allowed_keys: str):
    def _dep(principal: StaffPrincipal = Depends(get_staff_principal)) -> StaffPrincipal:
        if principal.user.is_owner:
            return principal
        if not any(k in principal.permissions for k in allowed_keys):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Missing one of required permissions: {', '.join(allowed_keys)}",
            )
        return principal

    return _dep


def get_optional_customer_principal(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> CustomerPrincipal | None:
    token = _extract_token(request, credentials, "gs_customer_token")
    if not token:
        return None
    try:
        payload = decode_token(token)
    except Exception:
        return None
    if payload.get("type") != "CUSTOMER":
        return None

    jti = payload.get("jti")
    now = datetime.now(UTC)
    session_row = db.scalar(
        select(AuthSession).where(
            AuthSession.jti == jti,
            AuthSession.actor_type == "CUSTOMER",
            AuthSession.revoked_at.is_(None),
            AuthSession.expires_at > now,
        )
    )
    if not session_row or not session_row.customer_id:
        return None

    customer = db.get(Customer, session_row.customer_id)
    if not customer or not customer.is_active:
        return None
    return CustomerPrincipal(customer=customer, session_jti=jti)


def get_customer_principal(
    principal: CustomerPrincipal | None = Depends(get_optional_customer_principal),
) -> CustomerPrincipal:
    if not principal:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Customer authentication required")
    return principal
