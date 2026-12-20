#!/usr/bin/env bash

set -Eeuo pipefail

umask 077

DB_PID=""
APP_PID=""
STARTUP_PID=""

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

    if [[ -n "$STARTUP_PID" ]]; then
        kill -TERM "$STARTUP_PID" 2>/dev/null || true
        wait "$STARTUP_PID" 2>/dev/null || true
    fi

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

log "Reserving public application port $PORT"

node -e '
const http = require("node:http");

const server = http.createServer((req, res) => {
    res.writeHead(503, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        "Retry-After": "5",
        "Connection": "close"
    });

    res.end(JSON.stringify({
        status: "STARTING"
    }));
});

server.on("error", error => {
    console.error("[RailAware] Startup listener: " + error.message);
    process.exit(1);
});

server.listen(Number(process.env.PORT), "0.0.0.0", () => {
    console.log("[RailAware] Public startup listener ready");
});
' &

STARTUP_PID=$!

PORT_READY=false

for attempt in $(seq 1 30); do

    kill -0 "$STARTUP_PID" 2>/dev/null \
        || fail "Startup listener exited"

    HTTP_CODE="$(curl \
        --silent \
        --max-time 2 \
        --output /dev/null \
        --write-out '%{http_code}' \
        "http://127.0.0.1:${PORT}/api/health" \
        || true)"

    if [[ "$HTTP_CODE" == "503" ]]; then
        PORT_READY=true
        break
    fi

    sleep 1

done

[[ "$PORT_READY" == "true" ]] \
    || fail "Public startup listener unavailable"

log "Starting DynamoDB Local"

java \
    -Xms32m \
    -Xmx128m \
    -XX:MaxDirectMemorySize=32m \
    -XX:+UseSerialGC \
    -XX:ActiveProcessorCount=1 \
    -Djava.library.path=/opt/dynamodb/DynamoDBLocal_lib \
    -Djava.net.preferIPv4Stack=true \
    --class-path "/opt/dynamodb/DynamoDBLocal.jar:/opt/dynamodb/DynamoDBLocal_lib/*" \
    /opt/dynamodb/LoopbackDynamoDB.java \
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
                            abortSignal: AbortSignal.timeout(15000)
                        }
                    );

                    if (result.Table?.TableStatus !== 'ACTIVE') {
                        throw new Error(`Table ${table} not active: ${result.Table?.TableStatus || "missing"}`);
                    }

                    if (table === 'FogMode_TrainSchedules') {
                        const index =
                            result.Table.GlobalSecondaryIndexes
                                ?.find(item =>
                                    item.IndexName ===
                                    'StationDepartureIndex'
                                );

                        if (!index || index.IndexStatus !== 'ACTIVE') {
                            throw new Error(`Historical index not active: ${index?.IndexStatus || "missing"}`);
                        }
                    }
                }

                console.log('[RailAware] Both database tables ready');
                return;
            } catch (error) {
                if (attempt === 1 || attempt % 5 === 0) {
                    const name = error?.name || 'UnknownError';
                    const message = String(
                        error?.message || 'No error message'
                    ).slice(0, 300);

                    console.log(
                        `[RailAware] Database readiness attempt ${attempt}/60: ${name}: ${message}`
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


log "Verifying database socket isolation"

node <<'RAILAWARE_SOCKET_CHECK'
const fs = require("node:fs");

const expectedPort = (8000).toString(16)
    .toUpperCase()
    .padStart(4, "0");

const expectedAddress = "0100007F";

function readListeners(file) {
    if (!fs.existsSync(file)) {
        return [];
    }

    return fs.readFileSync(file, "utf8")
        .trim()
        .split("\n")
        .slice(1)
        .map(line => line.trim().split(/\s+/))
        .filter(fields => fields[3] === "0A")
        .map(fields => fields[1])
        .filter(address => address.endsWith(
            ":" + expectedPort
        ));
}

if (!fs.existsSync("/proc/net/tcp")) {
    throw new Error("Linux socket inspection unavailable");
}

const ipv4 = readListeners("/proc/net/tcp");
const ipv6 = readListeners("/proc/net/tcp6");

if (
    ipv4.length !== 1 ||
    ipv4[0] !== expectedAddress + ":" + expectedPort ||
    ipv6.length !== 0
) {
    throw new Error(
        "Unsafe database listener: " +
        JSON.stringify({ ipv4, ipv6 })
    );
}

console.log(
    "[RailAware] VERIFIED: Database listens only on 127.0.0.1:8000"
);
RAILAWARE_SOCKET_CHECK

log "Releasing temporary startup listener"

kill -TERM "$STARTUP_PID"
wait "$STARTUP_PID" 2>/dev/null || true
STARTUP_PID=""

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
