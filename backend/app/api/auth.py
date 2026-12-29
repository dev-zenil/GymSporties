from datetime import UTC, datetime, timedelta
import secrets
import uuid

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
import pyotp
from pydantic import BaseModel, Field
from sqlalchemy import desc, func, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db
from app.core.security import (
    create_access_token,
    generate_otp_code,
    hash_password,
    hash_token,
    verify_password,
)
from app.models.core import AuthSession, OtpChallenge, Store, User
from app.models.customer import Customer
from app.services.audit import record_audit
from app.services.auth_deps import (
    CustomerPrincipal,
    StaffPrincipal,
    get_optional_customer_principal,
    get_staff_principal,
)

router = APIRouter(tags=["auth"])
settings = get_settings()


class OtpRequestPayload(BaseModel):
    mobile: str = Field(min_length=8, max_length=20)
    purpose: str = Field(default="CUSTOMER_LOGIN")  # CUSTOMER_LOGIN | STAFF_LOGIN | MOBILE_CHANGE
    channel: str = Field(default="SMS")  # SMS | WHATSAPP


class OtpVerifyPayload(BaseModel):
    mobile: str = Field(min_length=8, max_length=20)
    code: str = Field(min_length=4, max_length=12)
    purpose: str = Field(default="CUSTOMER_LOGIN")
    full_name: str | None = None


class DirectCustomerLoginPayload(BaseModel):
    mobile: str = Field(min_length=8, max_length=20)
    full_name: str | None = Field(default=None, max_length=120)


class StaffLoginPayload(BaseModel):
    username: str
    password: str


class StaffMfaVerifyPayload(BaseModel):
    challenge_token: str
    code: str


def _normalize_mobile(mobile: str) -> str:
    digits = "".join(ch for ch in mobile if ch.isdigit())
    if len(digits) == 11 and digits.startswith("0"):
        digits = digits[1:]
    if len(digits) == 10:
        return f"+91{digits}"
    if digits.startswith("91") and len(digits) == 12:
        return f"+{digits}"
    if mobile.startswith("+"):
        return f"+{digits}" if digits else mobile.strip()
    return f"+{digits}" if digits else mobile.strip()


@router.post("/api/auth/otp/request")
def request_otp(payload: OtpRequestPayload, request: Request, db: Session = Depends(get_db)):
    mobile = _normalize_mobile(payload.mobile)
    purpose = payload.purpose.upper()
    channel = payload.channel.upper()
    if purpose not in {"CUSTOMER_LOGIN", "STAFF_LOGIN", "MOBILE_CHANGE"}:
        raise HTTPException(status_code=400, detail="Unsupported OTP purpose")
    if channel not in {"SMS", "WHATSAPP"}:
        raise HTTPException(status_code=400, detail="Unsupported OTP channel")

    # Rate limit: max 5 challenges per mobile in last 10 minutes
    window_start = datetime.now(UTC) - timedelta(minutes=10)
    recent_count = db.scalar(
        select(func.count(OtpChallenge.id)).where(
            OtpChallenge.mobile == mobile,
            OtpChallenge.created_at >= window_start,
        )
    ) or 0
    if recent_count >= 5:
        raise HTTPException(status_code=429, detail="Too many OTP requests. Please try again later.")

    if purpose == "STAFF_LOGIN":
        staff = db.scalar(select(User).where(User.mobile == mobile, User.is_active.is_(True)))
        if not staff:
            raise HTTPException(status_code=404, detail="Active staff account not found for mobile")

    code = generate_otp_code()
    challenge = OtpChallenge(
        mobile=mobile,
        purpose=purpose,
        channel=channel,
        code_hash=hash_token(f"{mobile}:{purpose}:{code}"),
        sandbox_code=code if settings.OTP_PROVIDER == "sandbox" else None,
        expires_at=datetime.now(UTC) + timedelta(minutes=10),
    )
    db.add(challenge)
    db.commit()

    resp = {
        "ok": True,
        "mobile": mobile,
        "channel": channel,
        "expires_in_seconds": 600,
    }
    if settings.OTP_PROVIDER == "sandbox":
        resp["sandbox_otp"] = code
    return resp


@router.post("/api/auth/customer/direct-login")
def direct_customer_login(
    payload: DirectCustomerLoginPayload,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    mobile = _normalize_mobile(payload.mobile)
    clean_name = payload.full_name.strip() if payload.full_name and payload.full_name.strip() else None
    now = datetime.now(UTC)

    store = db.scalar(select(Store).where(Store.is_active.is_(True)))
    if not store:
        raise HTTPException(status_code=500, detail="No active store configured")

    customer = db.scalar(select(Customer).where(Customer.mobile == mobile))
    if not customer:
        digits = "".join(ch for ch in mobile if ch.isdigit())
        if len(digits) >= 10:
            customer = db.scalar(select(Customer).where(Customer.mobile.endswith(digits[-10:])))
    if not customer:
        if not clean_name:
            raise HTTPException(status_code=400, detail="Please enter your name to create an account")
        customer = Customer(
            store_id=store.id,
            mobile=mobile,
            full_name=clean_name,
        )
        db.add(customer)
        db.flush()
    else:
        if not customer.is_active:
            raise HTTPException(status_code=403, detail="Customer account is deactivated")
        if clean_name and not customer.full_name:
            customer.full_name = clean_name

    jti = secrets.token_urlsafe(24)
    ttl = timedelta(days=settings.CUSTOMER_SESSION_EXPIRE_DAYS)
    session = AuthSession(
        jti=jti,
        actor_type="CUSTOMER",
        customer_id=customer.id,
        mfa_verified=True,
        ip_address=request.client.host if request.client else None,
        user_agent=request.headers.get("user-agent"),
        expires_at=now + ttl,
    )
    db.add(session)
    token = create_access_token(
        subject=str(customer.id),
        actor_type="CUSTOMER",
        jti=jti,
        expires_delta=ttl,
    )
    record_audit(
        db,
        store_id=store.id,
        actor_type="CUSTOMER",
        actor_id=str(customer.id),
        action="CUSTOMER_DIRECT_LOGIN",
        entity_type="customer",
        entity_id=str(customer.id),
        meta={"mobile": customer.mobile, "full_name": customer.full_name},
    )
    db.commit()

    response.set_cookie(
        key="gs_customer_token",
        value=token,
        httponly=True,
        samesite="lax",
        secure=settings.COOKIE_SECURE,
        max_age=int(ttl.total_seconds()),
    )
    return {
        "access_token": token,
        "actor_type": "CUSTOMER",
        "customer": {
            "id": str(customer.id),
            "mobile": customer.mobile,
            "full_name": customer.full_name,
        },
    }


@router.post("/api/auth/otp/verify")
def verify_otp(payload: OtpVerifyPayload, request: Request, response: Response, db: Session = Depends(get_db)):
    mobile = _normalize_mobile(payload.mobile)
    purpose = payload.purpose.upper()
    now = datetime.now(UTC)

    challenge = db.scalar(
        select(OtpChallenge)
        .where(
            OtpChallenge.mobile == mobile,
            OtpChallenge.purpose == purpose,
            OtpChallenge.consumed_at.is_(None),
            OtpChallenge.expires_at > now,
        )
        .order_by(desc(OtpChallenge.created_at))
    )
    if not challenge:
        raise HTTPException(status_code=400, detail="No active OTP challenge found or OTP expired")

    if challenge.attempts >= challenge.max_attempts:
        raise HTTPException(status_code=429, detail="Maximum OTP attempts exceeded")

    expected_hash = hash_token(f"{mobile}:{purpose}:{payload.code.strip()}")
    if challenge.code_hash != expected_hash:
        challenge.attempts += 1
        db.commit()
        raise HTTPException(status_code=400, detail="Invalid OTP code")

    challenge.consumed_at = now

    if purpose == "CUSTOMER_LOGIN":
        store = db.scalar(select(Store).where(Store.is_active.is_(True)))
        if not store:
            raise HTTPException(status_code=500, detail="No active store configured")
        customer = db.scalar(select(Customer).where(Customer.mobile == mobile))
    if not customer:
        digits = "".join(ch for ch in mobile if ch.isdigit())
        if len(digits) >= 10:
            customer = db.scalar(select(Customer).where(Customer.mobile.endswith(digits[-10:])))
        if not customer:
            customer = Customer(
                store_id=store.id,
                mobile=mobile,
                full_name=payload.full_name,
            )
            db.add(customer)
            db.flush()
        elif not customer.is_active:
            raise HTTPException(status_code=403, detail="Customer account is deactivated")

        jti = secrets.token_urlsafe(24)
        ttl = timedelta(days=settings.CUSTOMER_SESSION_EXPIRE_DAYS)
        session = AuthSession(
            jti=jti,
            actor_type="CUSTOMER",
            customer_id=customer.id,
            mfa_verified=True,
            ip_address=request.client.host if request.client else None,
            user_agent=request.headers.get("user-agent"),
            expires_at=now + ttl,
        )
        db.add(session)
        token = create_access_token(
            subject=str(customer.id),
            actor_type="CUSTOMER",
            jti=jti,
            expires_delta=ttl,
        )
        db.commit()

        response.set_cookie(
            key="gs_customer_token",
            value=token,
            httponly=True,
            samesite="lax",
            secure=settings.COOKIE_SECURE,
            max_age=int(ttl.total_seconds()),
        )
        return {
            "access_token": token,
            "actor_type": "CUSTOMER",
            "customer": {
                "id": str(customer.id),
                "mobile": customer.mobile,
                "full_name": customer.full_name,
            },
        }

    if purpose == "STAFF_LOGIN":
        user = db.scalar(select(User).where(User.mobile == mobile, User.is_active.is_(True)))
        if not user:
            raise HTTPException(status_code=404, detail="Staff account not found")
        jti = secrets.token_urlsafe(24)
        ttl = timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
        session = AuthSession(
            jti=jti,
            actor_type="STAFF",
            user_id=user.id,
            mfa_verified=True,
            ip_address=request.client.host if request.client else None,
            user_agent=request.headers.get("user-agent"),
            expires_at=now + ttl,
        )
        user.last_login_at = now
        db.add(session)
        record_audit(
            db,
            store_id=user.store_id,
            actor_type="STAFF",
            actor_id=str(user.id),
            action="STAFF_OTP_LOGIN",
            entity_type="user",
            entity_id=str(user.id),
        )
        token = create_access_token(
            subject=str(user.id),
            actor_type="STAFF",
            jti=jti,
            expires_delta=ttl,
        )
        db.commit()
        response.set_cookie(
            key="gs_staff_token",
            value=token,
            httponly=True,
            samesite="lax",
            secure=settings.COOKIE_SECURE,
            max_age=int(ttl.total_seconds()),
        )
        return {
            "access_token": token,
            "actor_type": "STAFF",
            "user": {
                "id": str(user.id),
                "username": user.username,
                "full_name": user.full_name,
                "is_owner": user.is_owner,
            },
        }

    db.commit()
    return {"ok": True, "verified": True}


@router.post("/api/staff/login")
def staff_password_login(payload: StaffLoginPayload, request: Request, response: Response, db: Session = Depends(get_db)):
    uname = payload.username.strip().lower()
    user = db.scalar(select(User).where(func.lower(User.username) == uname, User.is_active.is_(True)))
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid username or password")

    now = datetime.now(UTC)
    jti = secrets.token_urlsafe(24)
    ttl = timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    session = AuthSession(
        jti=jti,
        actor_type="STAFF",
        user_id=user.id,
        mfa_verified=not user.mfa_enabled,
        ip_address=request.client.host if request.client else None,
        user_agent=request.headers.get("user-agent"),
        expires_at=now + ttl,
    )
    db.add(session)

    if user.mfa_enabled:
        challenge_token = create_access_token(
            subject=str(user.id),
            actor_type="STAFF_MFA_PENDING",
            jti=jti,
            expires_delta=timedelta(minutes=5),
        )
        db.commit()
        return {
            "mfa_required": True,
            "challenge_token": challenge_token,
        }

    user.last_login_at = now
    record_audit(
        db,
        store_id=user.store_id,
        actor_type="STAFF",
        actor_id=str(user.id),
        action="STAFF_LOGIN",
        entity_type="user",
        entity_id=str(user.id),
    )
    token = create_access_token(
        subject=str(user.id),
        actor_type="STAFF",
        jti=jti,
        expires_delta=ttl,
    )
    db.commit()
    response.set_cookie(
        key="gs_staff_token",
        value=token,
        httponly=True,
        samesite="lax",
        secure=settings.COOKIE_SECURE,
        max_age=int(ttl.total_seconds()),
    )
    return {
        "mfa_required": False,
        "access_token": token,
        "actor_type": "STAFF",
        "user": {
            "id": str(user.id),
            "username": user.username,
            "full_name": user.full_name,
            "is_owner": user.is_owner,
        },
    }


@router.post("/api/staff/mfa/verify")
def verify_staff_mfa(payload: StaffMfaVerifyPayload, response: Response, db: Session = Depends(get_db)):
    from app.core.security import decode_token

    try:
        decoded = decode_token(payload.challenge_token)
    except Exception:
        raise HTTPException(status_code=401, detail="Invalid or expired MFA challenge")

    if decoded.get("type") != "STAFF_MFA_PENDING":
        raise HTTPException(status_code=400, detail="Invalid challenge token")

    jti = decoded.get("jti")
    user_id = uuid.UUID(decoded["sub"])
    user = db.get(User, user_id)
    session = db.scalar(select(AuthSession).where(AuthSession.jti == jti, AuthSession.revoked_at.is_(None)))
    if not user or not session or not user.mfa_secret:
        raise HTTPException(status_code=401, detail="MFA session not found")

    totp = pyotp.TOTP(user.mfa_secret)
    if not totp.verify(payload.code.strip(), valid_window=1):
        raise HTTPException(status_code=400, detail="Invalid MFA code")

    now = datetime.now(UTC)
    session.mfa_verified = True
    user.last_login_at = now
    ttl = timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    token = create_access_token(
        subject=str(user.id),
        actor_type="STAFF",
        jti=jti,
        expires_delta=ttl,
    )
    record_audit(
        db,
        store_id=user.store_id,
        actor_type="STAFF",
        actor_id=str(user.id),
        action="STAFF_MFA_LOGIN",
        entity_type="user",
        entity_id=str(user.id),
    )
    db.commit()
    response.set_cookie(
        key="gs_staff_token",
        value=token,
        httponly=True,
        samesite="lax",
        secure=settings.COOKIE_SECURE,
        max_age=int(ttl.total_seconds()),
    )
    return {
        "access_token": token,
        "actor_type": "STAFF",
        "user": {
            "id": str(user.id),
            "username": user.username,
            "full_name": user.full_name,
            "is_owner": user.is_owner,
        },
    }


@router.get("/api/staff/me")
def get_staff_me(principal: StaffPrincipal = Depends(get_staff_principal)):
    return {
        "id": str(principal.user.id),
        "username": principal.user.username,
        "full_name": principal.user.full_name,
        "mobile": principal.user.mobile,
        "is_owner": principal.user.is_owner,
        "permissions": sorted(principal.permissions),
    }


@router.post("/api/auth/logout")
def logout(request: Request, response: Response, db: Session = Depends(get_db)):
    from app.core.security import decode_token

    for cookie_name in ("gs_staff_token", "gs_customer_token"):
        token = request.cookies.get(cookie_name)
        if token:
            try:
                decoded = decode_token(token)
                sess = db.scalar(select(AuthSession).where(AuthSession.jti == decoded.get("jti")))
                if sess and sess.revoked_at is None:
                    sess.revoked_at = datetime.now(UTC)
            except Exception:
                pass
        response.delete_cookie(cookie_name)
    db.commit()
    return {"ok": True}
