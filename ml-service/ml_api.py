
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from typing import Any
import logging
import json
from pathlib import Path
from functools import lru_cache

import os
import hmac
import re

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from ml_inference import load_models, predict_arrival
from historical_feature_lookup import (
    predict_connection_from_schedule,
)

logger = logging.getLogger("fog-mode-ml")
ZONE_MAPPING_PATH = (
    Path(__file__).resolve().parent
    / "data"
    / "processed"
    / "stations_zones_mapping.json"
)


@lru_cache(maxsize=1)
def load_station_zones():
    with ZONE_MAPPING_PATH.open(
        "r", encoding="utf-8"
    ) as file:
        return json.load(file)


def resolve_railway_zone(station_code: str) -> str:
    code = station_code.strip().upper()
    zone = load_station_zones().get(code)

    if not zone:
        raise ValueError(
            f"Railway zone unavailable for station {code}"
        )

    return zone


@asynccontextmanager
async def lifespan(app: FastAPI):
    models = load_models()
    app.state.model_names = list(models.keys())
    yield


# FOG_MODE_CLOUD_SECURITY_V1

CLOUD_MODE = (
    os.getenv("RENDER", "").lower() == "true"
    or os.getenv("ML_CLOUD_MODE", "").lower() == "true"
)

ML_API_KEY = os.getenv("ML_SERVICE_API_KEY", "")

if CLOUD_MODE and not re.fullmatch(
    r"[a-fA-F0-9]{64}", ML_API_KEY
):
    raise RuntimeError(
        "Cloud ML service requires a 64-character hexadecimal API key"
    )

app = FastAPI(
    title="Fog Mode ML Service",
    description="Trained LightGBM railway prediction service",
    version="2.0.0",
    lifespan=lifespan,
    docs_url=None if CLOUD_MODE else "/docs",
    redoc_url=None if CLOUD_MODE else "/redoc",
    openapi_url=None if CLOUD_MODE else "/openapi.json",
)



@app.middleware("http")
async def protect_ml_endpoints(request: Request, call_next):
    if ML_API_KEY or CLOUD_MODE:
        if not (
            request.method in ("GET", "HEAD")
            and request.url.path in ("/", "/health")
        ):
            supplied = request.headers.get("x-api-key", "")

            if not hmac.compare_digest(
                supplied.encode("utf-8"),
                ML_API_KEY.encode("utf-8")
            ):
                return JSONResponse(
                    status_code=401,
                    content={"detail": "Unauthorized ML request"}
                )

    return await call_next(request)

class PrebookingRequest(BaseModel):
    first_train_number: str
    second_train_number: str
    station_code: str
    railway_zone: str | None = None
    scheduled_arrival: datetime
    scheduled_departure: datetime


class ArrivalRequest(BaseModel):
    train_number: str
    station_code: str
    previous_station_code: str
    railway_zone: str
    station_sequence: int = Field(ge=1)
    distance_km: float = Field(ge=0)
    segment_distance_km: float = Field(ge=0)
    scheduled_segment_min: float = Field(gt=0)
    previous_delay_min: float = Field(ge=0)
    previous_departure_hour: int = Field(ge=0, le=23)
    scheduled_hour: int = Field(ge=0, le=23)
    weekday: int = Field(ge=0, le=6)
    is_weekend: int = Field(ge=0, le=1)


class ETARequest(BaseModel):
    dist_left_km: float = Field(ge=0)
    recent_speed_kmh: float | None = Field(
        default=None, gt=0
    )
    current_delay_min: float = 0
    sched_left_min: float = Field(ge=0)
    stops_left: float | None = Field(
        default=None, ge=0
    )
    hour: int = Field(ge=0, le=23)
    weekday: int = Field(ge=0, le=6)
    month: int = Field(ge=1, le=12)
    fog: float | None = None
    update_age_min: float = Field(default=0, ge=0)
    feed_is_stale: bool = False

    scheduled_arrival: datetime | None = None
    arrival_features: ArrivalRequest | None = None


@app.get("/")
def root():
    return {
        "service": "Fog Mode ML Service",
        "version": "2.0.0",
        "status": "running",
    }


@app.get("/health")
def health():
    return {
        "status": "healthy",
        "model_loaded": True,
        "models": app.state.model_names,
        "model_type": "LightGBM",
        "model_version": "fog-mode-lightgbm-v1",
        "historical_data_period": "September 2024",
    }


@app.post("/predict/prebooking-risk")
def prebooking_risk(request: PrebookingRequest):
    try:
        payload = request.model_dump()

        payload["station_code"] = (
            request.station_code.strip().upper()
        )

        resolved_zone = resolve_railway_zone(
            payload["station_code"]
        )

        if (
            request.railway_zone
            and request.railway_zone.strip().upper()
            != resolved_zone
        ):
            raise ValueError(
                "Provided railway zone does not match station mapping"
            )

        payload["railway_zone"] = resolved_zone

        result = predict_connection_from_schedule(
            **payload
        )

        result["railway_zone"] = resolved_zone

        return {
            **result,
            "modelVersion": "connection-lightgbm-v1",
            "predictionSource": "EXTERNAL_ML_SERVICE",
            "isMockPrediction": False,
            "isTrainedModelPrediction": True,
            "predictionMethod": "historical_lightgbm",
        }

    except ValueError as exc:
        raise HTTPException(
            status_code=422, detail=str(exc)
        ) from exc

    except Exception:
        logger.exception("Prebooking prediction failed")
        raise HTTPException(
            status_code=500,
            detail="Historical prediction failed",
        )


@app.post("/predict/arrival-delay")
def arrival_delay(request: ArrivalRequest):
    try:
        result = predict_arrival(request.model_dump())

        return {
            **result,
            "modelVersion": "arrival-lightgbm-v1",
            "predictionSource": "EXTERNAL_ML_SERVICE",
            "isMockPrediction": False,
            "isTrainedModelPrediction": True,
            "predictionMethod": "station_quantile_model",
        }

    except ValueError as exc:
        raise HTTPException(
            status_code=422, detail=str(exc)
        ) from exc

    except Exception:
        logger.exception("Arrival prediction failed")
        raise HTTPException(
            status_code=500,
            detail="Arrival prediction failed",
        )


@app.post("/predict/eta")
def predict_eta(request: ETARequest):
    now = datetime.now(timezone.utc)

    if (
        request.arrival_features is not None
        and request.scheduled_arrival is not None
        and not request.feed_is_stale
        and request.update_age_min <= 10
    ):
        scheduled = request.scheduled_arrival

        if scheduled.tzinfo is None:
            raise HTTPException(
                status_code=422,
                detail="Scheduled arrival must include timezone",
            )

        result = arrival_delay(request.arrival_features)

        scheduled = scheduled.astimezone(timezone.utc)

        arrival_p10 = scheduled + timedelta(
            minutes=result["p10_delay_min"]
        )
        arrival_p50 = scheduled + timedelta(
            minutes=result["p50_delay_min"]
        )
        arrival_p90 = scheduled + timedelta(
            minutes=result["p90_delay_min"]
        )

        width = (
            result["p90_delay_min"]
            - result["p10_delay_min"]
        )

        confidence = 1 / (1 + width / 60)

        return {
            **result,
            "predictedArrival": arrival_p50.isoformat(),
            "estimatedRemainingMinutes": max(
                0,
                (arrival_p50 - now).total_seconds() / 60,
            ),
            "predictionConfidence": confidence,
            "confidenceIsCalibrated": False,
            "method": "station_quantile_model",
            "arrivalP10": arrival_p10.isoformat(),
            "arrivalP50": arrival_p50.isoformat(),
            "arrivalP90": arrival_p90.isoformat(),
        }

    # Do not fabricate missing trained-model features.
    # Use an explicitly labelled timetable baseline.

    if request.scheduled_arrival is not None:
        scheduled = request.scheduled_arrival

        if scheduled.tzinfo is None:
            raise HTTPException(
                status_code=422,
                detail="Scheduled arrival must include timezone",
            )

        predicted = scheduled.astimezone(
            timezone.utc
        ) + timedelta(minutes=request.current_delay_min)

        remaining = max(
            0,
            (predicted - now).total_seconds() / 60,
        )

    else:
        remaining = max(
            0,
            request.sched_left_min
            + request.current_delay_min,
        )

        predicted = now + timedelta(minutes=remaining)

    return {
        "predictedArrival": predicted.isoformat(),
        "estimatedRemainingMinutes": remaining,
        "predictionConfidence": 0.25,
        "confidenceIsCalibrated": False,
        "modelVersion": "timetable-baseline-v1",
        "predictionSource": "EXTERNAL_ML_SERVICE",
        "isMockPrediction": False,
        "isTrainedModelPrediction": False,
        "predictionMethod": "timetable_baseline",
        "method": "timetable_baseline",
        "warning": (
            "Fresh station-level observations unavailable. "
            "Timetable baseline used instead of trained ML."
        ),
    }


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(
        "ml_api:app",
        host="127.0.0.1",
        port=8001,
        reload=False,
    )
