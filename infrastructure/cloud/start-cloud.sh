#!/usr/bin/env bash

set -Eeuo pipefail

umask 077

DB_PID=""
APP_PID=""

SEED_DIR="/opt/database-seed"
DB_DIR="/app/runtime/database"

log() {
    printf '[RailAware] %s\n' "$1"
}

fail() {
    log "ERROR: $1"
    exit 1
}

cleanup() {
    trap - EXIT TERM INT

    log "Stopping cloud runtime"

    if [[ -n "$APP_PID" ]]; then
        kill -TERM "$APP_PID" 2>/dev/null || true
    fi

    if [[ -n "$DB_PID" ]]; then
        kill -TERM "$DB_PID" 2>/dev/null || true
    fi

    if [[ -n "$APP_PID" ]]; then
        wait "$APP_PID" 2>/dev/null || true
    fi

    if [[ -n "$DB_PID" ]]; then
        wait "$DB_PID" 2>/dev/null || true
    fi
}

trap cleanup EXIT
trap 'exit 143' TERM
trap 'exit 130' INT

log "Starting RailAware cloud runtime"

# ----------------------------------------------------------
# Validate the intended cloud environment.
# ----------------------------------------------------------

[[ "${RENDER:-}" == "true" ]] \
    || fail "Render environment required"

[[ "${NODE_ENV:-}" == "production" ]] \
    || fail "Production mode required"

[[ "${DEMO_CLOUD_MODE:-}" == "true" ]] \
    || fail "Cloud demo mode required"

[[ "${DEMO_ACCESS_ENABLED:-}" == "true" ]] \
    || fail "Demo safeguards required"

[[ "${DEMO_PUBLIC_ACCESS:-}" == "true" ]] \
    || fail "Explicit public demo access required"

[[ "${DYNAMODB_ENDPOINT:-}" == "http://127.0.0.1:8000" ]] \
    || fail "Unexpected database endpoint"

[[ "${DYNAMODB_TABLE_NAME:-}" == "FogModeDemo" ]] \
    || fail "Unexpected application table"

[[ "${HISTORICAL_SCHEDULE_TABLE:-}" == "FogMode_TrainSchedules" ]] \
    || fail "Unexpected historical table"

[[ "${ML_SERVICE_URL:-}" == "https://fog-mode-ml.onrender.com" ]] \
    || fail "Unexpected ML service URL"

[[ "${PORT:-}" =~ ^[0-9]{4,5}$ ]] \
    || fail "Invalid application port"

(( 10#$PORT >= 1024 && 10#$PORT <= 65535 )) \
    || fail "Application port out of range"

[[ "$PORT" != "8000" ]] \
    || fail "Application port conflicts with database"

# Run the existing application guard before database startup.
# The guard validates secrets without printing their values.

cd /app/backend

node -e "require('./dist/config/demoRuntimeGuard').assertSafeRuntime()"

log "Runtime safeguards validated"

# ----------------------------------------------------------
# Prepare the writable database.
# ----------------------------------------------------------

[[ -s "$SEED_DIR/shared-local-instance.db" ]] \
    || fail "Historical database seed missing"

[[ -s /app/frontend/dist/index.html ]] \
    || fail "Compiled frontend missing"

[[ -s /app/backend/dist/server.js ]] \
    || fail "Compiled backend missing"

mkdir -p "$DB_DIR"

if [[ ! -e "$DB_DIR/shared-local-instance.db" ]]; then

    log "Initializing clean database from image seed"

    cp "$SEED_DIR/shared-local-instance.db" \
       "$DB_DIR/shared-local-instance.db.tmp"

    chmod 600 "$DB_DIR/shared-local-instance.db.tmp"

    mv "$DB_DIR/shared-local-instance.db.tmp" \
       "$DB_DIR/shared-local-instance.db"

else

    log "Using existing container database"

fi

[[ -s "$DB_DIR/shared-local-instance.db" ]] \
    || fail "Writable database missing"

# ----------------------------------------------------------
# Start DynamoDB Local.
# ----------------------------------------------------------

log "Starting DynamoDB Local"

java \
    -Xms32m \
    -Xmx128m \
    -XX:MaxDirectMemorySize=32m \
    -XX:+UseSerialGC \
    -XX:ActiveProcessorCount=1 \
    -Djava.library.path=/opt/dynamodb/DynamoDBLocal_lib \
    -jar /opt/dynamodb/DynamoDBLocal.jar \
    -sharedDb \
    -disableTelemetry \
    -port 8000 \
    -dbPath "$DB_DIR" &

DB_PID=$!

# ----------------------------------------------------------
# Verify database readiness through signed SDK requests.
# ----------------------------------------------------------

log "Waiting for database readiness"

node <<'NODE'
const {
    DynamoDBClient,
    DescribeTableCommand
} = require('@aws-sdk/client-dynamodb');

const client = new DynamoDBClient({
    region: 'ap-south-1',
    endpoint: 'http://127.0.0.1:8000',
    credentials: {
        accessKeyId: 'local',
        secretAccessKey: 'local'
    },
    maxAttempts: 1
});

const tables = [
    'FogModeDemo',
    'FogMode_TrainSchedules'
];

const sleep = ms =>
    new Promise(resolve => setTimeout(resolve, ms));

async function main() {
    try {
        for (let attempt = 1; attempt <= 60; attempt++) {
            try {
                for (const table of tables) {
                    const result = await client.send(
                        new DescribeTableCommand({
                            TableName: table
                        }),
                        {
                            abortSignal: AbortSignal.timeout(3000)
                        }
                    );

                    if (result.Table?.TableStatus !== 'ACTIVE') {
                        throw new Error('Table not active');
                    }

                    if (table === 'FogMode_TrainSchedules') {
                        const index =
                            result.Table.GlobalSecondaryIndexes
                                ?.find(item =>
                                    item.IndexName ===
                                    'StationDepartureIndex'
                                );

                        if (!index || index.IndexStatus !== 'ACTIVE') {
                            throw new Error('Historical index not active');
                        }
                    }
                }

                console.log('[RailAware] Both database tables ready');
                return;
            } catch {
                if (attempt % 5 === 0) {
                    console.log(
                        `[RailAware] Database readiness attempt ${attempt}/60`
                    );
                }

                await sleep(1000);
            }
        }

        throw new Error('Database readiness deadline exceeded');
    } finally {
        client.destroy();
    }
}

main().catch(error => {
    console.error('[RailAware] ' + error.message);
    process.exitCode = 1;
});
NODE

kill -0 "$DB_PID" 2>/dev/null \
    || fail "Database process stopped unexpectedly"

# ----------------------------------------------------------
# Start the Express application.
# ----------------------------------------------------------

log "Starting RailAware web application"

cd /app/backend

node dist/server.js &

APP_PID=$!

log "Database and application processes launched"

# Exit the container if either required process terminates.
# The EXIT trap stops the remaining process.

set +e

wait -n "$DB_PID" "$APP_PID"

STATUS=$?

set -e

log "Required process exited with status $STATUS"

if [[ "$STATUS" == "0" ]]; then
    STATUS=1
fi

exit "$STATUS"
