# syntax=docker/dockerfile:1

# ==========================================================
# Stage 1: Build the React frontend
# ==========================================================

FROM node:22.19.0-bookworm-slim AS frontend-build

WORKDIR /app/frontend

COPY frontend/package.json frontend/package-lock.json ./

RUN npm ci --include=dev

COPY frontend/ ./

ENV VITE_API_BASE_URL=/api
ENV VITE_DEMO_MODE=true
ENV VITE_CLOUD_DEMO=true
ENV VITE_GOOGLE_MAPS_API_KEY=""

RUN npm run build \
    && test -s dist/index.html

# ==========================================================
# Stage 2: Build the Express backend
# ==========================================================

FROM node:22.19.0-bookworm-slim AS backend-build

WORKDIR /app/backend

COPY backend/package.json backend/package-lock.json ./

RUN npm ci --include=dev

COPY backend/ ./

RUN npm run build \
    && test -s dist/server.js \
    && npm prune --omit=dev

# ==========================================================
# Stage 3: Prepare DynamoDB Local runtime
# ==========================================================

FROM node:22.19.0-bookworm-slim AS database-base

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        openjdk-17-jdk-headless \
        ca-certificates \
        curl \
        tini \
        bash \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /opt/dynamodb

RUN curl --fail --show-error --silent --location \
        --retry 3 \
        https://s3.us-west-2.amazonaws.com/dynamodb-local/dynamodb_local_latest.tar.gz \
        -o /tmp/dynamodb.tar.gz \
    && curl --fail --show-error --silent --location \
        --retry 3 \
        https://s3.us-west-2.amazonaws.com/dynamodb-local/dynamodb_local_latest.tar.gz.sha256 \
        -o /tmp/dynamodb.sha256 \
    && expected="$(awk '{print $1}' /tmp/dynamodb.sha256)" \
    && test "${#expected}" -eq 64 \
    && printf '%s  %s\n' "$expected" /tmp/dynamodb.tar.gz \
        | sha256sum -c - \
    && tar -xzf /tmp/dynamodb.tar.gz -C /opt/dynamodb \
    && rm /tmp/dynamodb.tar.gz /tmp/dynamodb.sha256 \
    && test -s DynamoDBLocal.jar

# ==========================================================
# Stage 4: Build a clean historical database
# ==========================================================

FROM database-base AS database-build

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        python3 \
        python3-venv \
    && rm -rf /var/lib/apt/lists/*

RUN python3 -m venv /opt/bootstrap-venv \
    && /opt/bootstrap-venv/bin/pip install \
        --no-cache-dir boto3==1.38.46

WORKDIR /app

COPY infrastructure/cloud/bootstrap_database.py \
    infrastructure/cloud/bootstrap_database.py

COPY infrastructure/dynamodb/table.json \
    infrastructure/dynamodb/table.json

COPY ml-service/data/processed/dynamodb_train_schedules.csv \
    ml-service/data/processed/dynamodb_train_schedules.csv

RUN mkdir -p /opt/database-seed

RUN --network=none set -eu; \
    java \
        -Xms64m \
        -Xmx512m \
        -Djava.library.path=/opt/dynamodb/DynamoDBLocal_lib \
        -jar /opt/dynamodb/DynamoDBLocal.jar \
        -sharedDb \
        -disableTelemetry \
        -port 8000 \
        -dbPath /opt/database-seed \
        > /tmp/dynamodb-build.log 2>&1 & \
    db_pid=$!; \
    trap 'kill "$db_pid" 2>/dev/null || true; wait "$db_pid" 2>/dev/null || true' EXIT; \
    if ! RAILAWARE_IMAGE_BUILD=true \
        FOG_CLOUD_BOOTSTRAP=true \
        DYNAMODB_ENDPOINT=http://127.0.0.1:8000 \
        DYNAMODB_TABLE_NAME=FogModeDemo \
        HISTORICAL_SCHEDULE_TABLE=FogMode_TrainSchedules \
        /opt/bootstrap-venv/bin/python -u \
        infrastructure/cloud/bootstrap_database.py; then \
        cat /tmp/dynamodb-build.log; \
        exit 1; \
    fi; \
    kill "$db_pid"; \
    wait "$db_pid" || true; \
    trap - EXIT; \
    test -s /opt/database-seed/shared-local-instance.db

# ==========================================================
# Stage 5: Final cloud runtime
# ==========================================================

FROM database-base AS runtime

WORKDIR /app

COPY --from=backend-build --chown=node:node \
    /app/backend/dist /app/backend/dist

COPY --from=backend-build --chown=node:node \
    /app/backend/node_modules /app/backend/node_modules

COPY --from=backend-build --chown=node:node \
    /app/backend/package.json /app/backend/package.json

COPY --from=frontend-build --chown=node:node \
    /app/frontend/dist /app/frontend/dist

COPY --from=database-build --chown=node:node \
    /opt/database-seed /opt/database-seed

COPY infrastructure/cloud/LoopbackDynamoDB.java /opt/dynamodb/LoopbackDynamoDB.java

RUN javac --release 17 \
        -d /opt/dynamodb \
        /opt/dynamodb/LoopbackDynamoDB.java \
    && test -s /opt/dynamodb/LoopbackDynamoDB.class

RUN --network=none set -eu; \
    java \
        -Xms32m \
        -Xmx128m \
        -XX:+UseSerialGC \
        -XX:ActiveProcessorCount=1 \
        -Djava.net.preferIPv4Stack=true \
        -Djava.library.path=/opt/dynamodb/DynamoDBLocal_lib \
        -cp "/opt/dynamodb:/opt/dynamodb/DynamoDBLocal.jar:/opt/dynamodb/DynamoDBLocal_lib/*" \
        LoopbackDynamoDB \
        -inMemory \
        -sharedDb \
        -disableTelemetry \
        -port 8000 \
        > /tmp/loopback-build-test.log 2>&1 & \
    db_pid=$!; \
    trap 'cat /tmp/loopback-build-test.log; kill "$db_pid" 2>/dev/null || true; wait "$db_pid" 2>/dev/null || true' EXIT; \
    ready=0; \
    for attempt in $(seq 1 60); do \
        kill -0 "$db_pid" 2>/dev/null || exit 1; \
        if curl --silent --max-time 2 \
            http://127.0.0.1:8000/ > /dev/null; then \
            ready=1; \
            break; \
        fi; \
        sleep 1; \
    done; \
    test "$ready" = 1; \
    node -e 'const fs=require("fs"); const read=p=>fs.existsSync(p)?fs.readFileSync(p,"utf8").trim().split("\n").slice(1).map(l=>l.trim().split(/\s+/)).filter(f=>f[3]==="0A"&&f[1].endsWith(":1F40")).map(f=>f[1]):[]; const v4=read("/proc/net/tcp"),v6=read("/proc/net/tcp6"); if(v4.length!==1||v4[0]!=="0100007F:1F40"||v6.length!==0)throw Error("Unsafe database socket "+JSON.stringify({v4,v6})); console.log("PASS: Actual cloud JAR loopback isolation");'; \
    kill "$db_pid"; \
    wait "$db_pid" || true; \
    cat /tmp/loopback-build-test.log; \
    trap - EXIT; \
    rm -f /tmp/loopback-build-test.log
COPY infrastructure/cloud/start-cloud.sh \
    /usr/local/bin/start-cloud.sh

RUN chmod 755 /usr/local/bin/start-cloud.sh \
    && mkdir -p /app/runtime/database \
    && chown -R node:node /app/runtime

ENV NODE_ENV=production
ENV PORT=10000

ENV DEMO_CLOUD_MODE=true
ENV DEMO_ACCESS_ENABLED=true
ENV DEMO_PUBLIC_ACCESS=true

ENV DYNAMODB_MODE=aws
ENV DYNAMODB_TABLE_NAME=FogModeDemo
ENV DYNAMODB_ENDPOINT=http://127.0.0.1:8000
ENV AWS_REGION=ap-south-1

ENV HISTORICAL_CATALOG_ENABLED=true
ENV HISTORICAL_SCHEDULE_TABLE=FogMode_TrainSchedules

ENV AWS_EVENT_BUS_MODE=local
ENV SNS_MODE=local
ENV OTP_PROVIDER_MODE=mock
ENV TRAIN_PROVIDER_MODE=mock

ENV ALLOW_DEV_OTP_HINT=true
ENV OTP_EXPIRY_SECONDS=300
ENV OTP_MAX_ATTEMPTS=5
ENV JWT_EXPIRES_IN=8h

ENV ML_PROVIDER_MODE=external
ENV ML_SERVICE_URL=https://fog-mode-ml.onrender.com

ENV SUPABASE_ENABLED=false
ENV GOOGLE_MAPS_API_KEY=""
ENV MONITORING_INTERVAL_MS=120000

ENV NODE_OPTIONS=--max-old-space-size=128

USER node

EXPOSE 10000

ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["/usr/local/bin/start-cloud.sh"]
