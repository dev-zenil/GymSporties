from typing import Any
import uuid

from sqlalchemy.orm import Session

from app.models.core import AuditEvent


def record_audit(
    db: Session,
    *,
    store_id: uuid.UUID | None,
    actor_type: str,
    actor_id: str | None,
    action: str,
    entity_type: str,
    entity_id: str | None = None,
    reason: str | None = None,
    meta: dict[str, Any] | None = None,
    ip_address: str | None = None,
) -> AuditEvent:
    event = AuditEvent(
        store_id=store_id,
        actor_type=actor_type,
        actor_id=actor_id,
        action=action,
        entity_type=entity_type,
        entity_id=entity_id,
        reason=reason,
        meta=meta,
        ip_address=ip_address,
    )
    db.add(event)
    return event
