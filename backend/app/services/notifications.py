from datetime import UTC, datetime
import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models.customer import CustomerConsent
from app.models.ops import NotificationAttempt, NotificationOutbox

settings = get_settings()


def queue_customer_notification(
    db: Session,
    *,
    store_id: uuid.UUID,
    customer_id: uuid.UUID,
    channel: str,
    event_key: str,
    recipient: str,
    payload: dict,
    idempotency_key: str,
    require_consent: bool = True,
) -> NotificationOutbox:
    existing = db.scalar(select(NotificationOutbox).where(NotificationOutbox.idempotency_key == idempotency_key))
    if existing:
        return existing

    has_consent = True
    if require_consent and channel in {"WHATSAPP", "SMS"}:
        consent = db.scalar(
            select(CustomerConsent).where(
                CustomerConsent.customer_id == customer_id,
                CustomerConsent.channel == channel,
            )
        )
        has_consent = bool(consent and consent.is_opted_in and consent.revoked_at is None)

    outbox = NotificationOutbox(
        store_id=store_id,
        customer_id=customer_id,
        channel=channel,
        event_key=event_key,
        recipient=recipient,
        payload_json=payload,
        idempotency_key=idempotency_key,
        status="PENDING" if has_consent else "SKIPPED_NO_CONSENT",
    )
    db.add(outbox)
    db.flush()

    if has_consent:
        dispatch_outbox_item(db, outbox)

    return outbox


def dispatch_outbox_item(db: Session, outbox: NotificationOutbox) -> NotificationOutbox:
    """
    Sandbox-first provider dispatcher.
    Real WhatsApp Business API / SMS gateway adapters plug in here without altering billing transactions.
    """
    provider = settings.WHATSAPP_PROVIDER if outbox.channel == "WHATSAPP" else settings.SMS_PROVIDER
    outbox.attempts += 1

    if provider == "sandbox":
        outbox.status = "SENT"
        outbox.sent_at = datetime.now(UTC)
        outbox.last_error = None
        db.add(
            NotificationAttempt(
                outbox_id=outbox.id,
                provider="sandbox",
                status="SENT",
                response_text=f"Sandbox simulated {outbox.channel} delivery for {outbox.event_key}",
            )
        )
    else:
        # Provider configured but live transport not yet wired
        outbox.status = "FAILED"
        outbox.last_error = f"Live provider '{provider}' adapter not configured"
        db.add(
            NotificationAttempt(
                outbox_id=outbox.id,
                provider=provider,
                status="FAILED",
                response_text=outbox.last_error,
            )
        )
    return outbox
