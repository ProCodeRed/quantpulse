from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from ..auth import get_current_user
from ..database import get_db
from ..ml_engine import serialize_model_version, train_and_register_model
from ..models import ModelVersion, TrainingRun, User
from ..schemas import ModelVersionOut, TrainRequest, TrainResponseOut, TrainingRunOut

router = APIRouter(prefix="/api/models", tags=["ML Model Registry"])


@router.get("", response_model=list[ModelVersionOut])
def list_models(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    models = db.query(ModelVersion).order_by(ModelVersion.created_at.desc(), ModelVersion.id.desc()).all()
    return [serialize_model_version(m) for m in models]


@router.get("/runs", response_model=list[TrainingRunOut])
def list_training_runs(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    runs = db.query(TrainingRun).order_by(TrainingRun.created_at.desc(), TrainingRun.id.desc()).limit(30).all()
    return [TrainingRunOut.model_validate(r) for r in runs]


@router.post("/train", response_model=TrainResponseOut)
def train_model(
    payload: TrainRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        mv, promoted, prev_f1 = train_and_register_model(
            db,
            algorithm=payload.algorithm,
            horizon_days=payload.horizon_days,
            buy_threshold_pct=payload.buy_threshold_pct,
            sell_threshold_pct=payload.sell_threshold_pct,
            tickers=payload.tickers,
            trigger_reason="manual_retrain",
            trained_by=current_user.email,
            force_promote=payload.force_promote,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))

    msg = (
        f"Trained {mv.version_tag} ({mv.algorithm}) — F1: {mv.f1_macro:.3f}, Acc: {mv.accuracy:.3f}. "
        + ("Promoted to active model!" if promoted else "Saved as challenger candidate (did not beat active F1).")
    )
    return TrainResponseOut(
        model=serialize_model_version(mv),
        promoted=promoted,
        previous_f1=round(prev_f1, 4) if prev_f1 is not None else None,
        message=msg,
    )


@router.post("/{model_id}/activate", response_model=ModelVersionOut)
def activate_model(
    model_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    target = db.query(ModelVersion).filter(ModelVersion.id == model_id).first()
    if not target:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Model version not found.")

    db.query(ModelVersion).filter(ModelVersion.is_active.is_(True)).update(
        {"is_active": False, "status": "archived"}
    )
    target.is_active = True
    target.status = "active"
    db.add(
        TrainingRun(
            ticker="ALL",
            action="manual_promote",
            rows_ingested=0,
            model_version_tag=target.version_tag,
            f1_macro=target.f1_macro,
            promoted=True,
            summary=f"Activated {target.version_tag} ({target.algorithm}) by {current_user.email}.",
        )
    )
    db.commit()
    db.refresh(target)
    return serialize_model_version(target)
