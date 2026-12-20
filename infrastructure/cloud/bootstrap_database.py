import csv
import hashlib
import sys
import json
import os
import time

from decimal import Decimal
from pathlib import Path

import boto3
from botocore.config import Config
from botocore.exceptions import (
    EndpointConnectionError,
    ConnectionClosedError,
)

ROOT = Path(__file__).resolve().parents[2]

ENDPOINT = "http://127.0.0.1:8000"

APP_TABLE = "FogModeDemo"
SCHEDULE_TABLE = "FogMode_TrainSchedules"

EXPECTED_ROWS = 186119

CSV_PATH = (
    ROOT
    / "ml-service"
    / "data"
    / "processed"
    / "dynamodb_train_schedules.csv"
)

SCHEMA_PATH = (
    ROOT
    / "infrastructure"
    / "dynamodb"
    / "table.json"
)

def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def main():

    require(
        sys.platform.startswith("linux"),
        "Bootstrap is restricted to Linux build environments",
    )

    require(
        os.environ.get("RAILAWARE_IMAGE_BUILD") == "true",
        "Explicit image build authorization required",
    )

    require(
        os.environ.get("FOG_CLOUD_BOOTSTRAP") == "true",
        "Explicit bootstrap authorization required",
    )

    require(
        os.environ.get("DYNAMODB_ENDPOINT") == ENDPOINT,
        "Only the designated loopback endpoint is allowed",
    )

    require(
        os.environ.get("DYNAMODB_TABLE_NAME") == APP_TABLE,
        "Incorrect application table",
    )

    require(
        os.environ.get("HISTORICAL_SCHEDULE_TABLE")
        == SCHEDULE_TABLE,
        "Incorrect historical table",
    )

    require(CSV_PATH.is_file(), "Historical CSV missing")
    require(SCHEMA_PATH.is_file(), "Table schema missing")

    expected_sha256 = (
        "f14f310595316478f1352daa98cb40dec"
        "7abe1e1b745b6275713d393930e10ba"
    )

    digest = hashlib.sha256()

    with CSV_PATH.open("rb") as source_file:
        for chunk in iter(
            lambda: source_file.read(1024 * 1024),
            b"",
        ):
            digest.update(chunk)

    require(
        digest.hexdigest() == expected_sha256,
        "Historical CSV checksum mismatch or unresolved Git LFS pointer",
    )

    print("PASS: Historical CSV SHA-256", flush=True)

    resource = boto3.resource(
        "dynamodb",
        endpoint_url=ENDPOINT,
        region_name="ap-south-1",
        aws_access_key_id="local",
        aws_secret_access_key="local",
        config=Config(
            connect_timeout=3,
            read_timeout=30,
            retries={"max_attempts": 2},
        ),
    )

    client = resource.meta.client

    print("Waiting for DynamoDB Local", flush=True)

    for attempt in range(60):
        try:
            client.list_tables()
            break
        except (
            EndpointConnectionError,
            ConnectionClosedError,
        ):
            time.sleep(1)
    else:
        raise RuntimeError("DynamoDB Local unavailable")

    require(
        not client.list_tables().get("TableNames"),
        "Image bootstrap requires a fresh empty database",
    )

    print("PASS: Fresh database verified", flush=True)

    def ensure_table(definition):

        name = definition["TableName"]

        try:
            client.describe_table(TableName=name)
        except client.exceptions.ResourceNotFoundException:
            client.create_table(**definition)

        client.get_waiter("table_exists").wait(
            TableName=name,
            WaiterConfig={
                "Delay": 1,
                "MaxAttempts": 120,
            },
        )

        actual = client.describe_table(
            TableName=name
        )["Table"]

        require(
            actual["TableStatus"] == "ACTIVE",
            f"Table not active: {name}",
        )

        def key_signature(keys):
            return {
                (k["AttributeName"], k["KeyType"])
                for k in keys
            }

        require(
            key_signature(actual["KeySchema"])
            == key_signature(definition["KeySchema"]),
            f"Incorrect primary key: {name}",
        )

        expected_indexes = {
            index["IndexName"]: (
                key_signature(index["KeySchema"]),
                index["Projection"]["ProjectionType"],
            )
            for index in definition.get(
                "GlobalSecondaryIndexes", []
            )
        }

        actual_indexes = {
            index["IndexName"]: (
                key_signature(index["KeySchema"]),
                index["Projection"]["ProjectionType"],
            )
            for index in actual.get(
                "GlobalSecondaryIndexes", []
            )
        }

        require(
            actual_indexes == expected_indexes,
            f"Incorrect secondary indexes: {name}",
        )

        print(f"PASS: Table ready: {name}", flush=True)

        return resource.Table(name)

    with SCHEMA_PATH.open(
        encoding="utf-8"
    ) as file:
        app_definition = json.load(file)

    app_definition["TableName"] = APP_TABLE

    ttl_definition = app_definition.pop(
        "TimeToLiveSpecification"
    )

    ensure_table(app_definition)

    ttl = client.describe_time_to_live(
        TableName=APP_TABLE
    )["TimeToLiveDescription"]

    if ttl["TimeToLiveStatus"] == "DISABLED":
        client.update_time_to_live(
            TableName=APP_TABLE,
            TimeToLiveSpecification=ttl_definition,
        )
    else:
        require(
            ttl.get("AttributeName") == "TTL"
            and ttl["TimeToLiveStatus"]
            in ("ENABLED", "ENABLING"),
            "Unexpected TTL configuration",
        )

    schedule_definition = {
        "TableName": SCHEDULE_TABLE,
        "BillingMode": "PAY_PER_REQUEST",
        "AttributeDefinitions": [
            {
                "AttributeName": "train_number",
                "AttributeType": "S",
            },
            {
                "AttributeName": "station_sequence",
                "AttributeType": "N",
            },
            {
                "AttributeName": "station_code",
                "AttributeType": "S",
            },
            {
                "AttributeName": "station_departure_key",
                "AttributeType": "S",
            },
        ],
        "KeySchema": [
            {
                "AttributeName": "train_number",
                "KeyType": "HASH",
            },
            {
                "AttributeName": "station_sequence",
                "KeyType": "RANGE",
            },
        ],
        "GlobalSecondaryIndexes": [
            {
                "IndexName": "StationDepartureIndex",
                "KeySchema": [
                    {
                        "AttributeName": "station_code",
                        "KeyType": "HASH",
                    },
                    {
                        "AttributeName": "station_departure_key",
                        "KeyType": "RANGE",
                    },
                ],
                "Projection": {
                    "ProjectionType": "ALL",
                },
            }
        ],
    }

    table = ensure_table(schedule_definition)

    def convert(row):

        item = dict(row)

        item["station_sequence"] = int(
            item["station_sequence"]
        )

        item["distance_km"] = Decimal(
            item["distance_km"]
        )

        require(
            item["distance_km"].is_finite()
            and item["distance_km"] >= 0,
            "Invalid distance",
        )

        for field in (
            "is_first_recorded_stop",
            "is_last_recorded_stop",
        ):
            value = item[field].strip().lower()

            require(
                value in ("true", "false"),
                f"Invalid boolean: {field}",
            )

            item[field] = value == "true"

        return item

    print("Validating historical CSV", flush=True)

    seen = set()
    sample = None
    count = 0

    with CSV_PATH.open(
        encoding="utf-8-sig", newline=""
    ) as file:

        for row in csv.DictReader(file):

            item = convert(row)

            key = (
                item["train_number"],
                item["station_sequence"],
            )

            require(
                key not in seen,
                "Duplicate historical primary key",
            )

            seen.add(key)

            if sample is None:
                sample = item

            count += 1

    require(
        count == EXPECTED_ROWS,
        f"Unexpected CSV record count: {count}",
    )

    del seen

    print(
        f"PASS: Validated {count} historical records",
        flush=True,
    )

    def database_count():

        total = 0

        options = {
            "Select": "COUNT",
            "ConsistentRead": True,
            "Limit": 1000,
        }

        pages = 0

        while True:

            response = table.scan(**options)

            total += response["Count"]
            pages += 1

            if pages % 25 == 0:
                print(
                    f"Count verification: {total} records",
                    flush=True,
                )

            last_key = response.get(
                "LastEvaluatedKey"
            )

            if not last_key:
                return total

            options["ExclusiveStartKey"] = last_key

    existing_count = database_count()

    require(
        existing_count == 0,
        "Historical table must be empty before image import",
    )

    if existing_count != EXPECTED_ROWS:

        print("Importing historical records", flush=True)

        imported = 0

        with CSV_PATH.open(
            encoding="utf-8-sig", newline=""
        ) as file:

            with table.batch_writer(
                overwrite_by_pkeys=[
                    "train_number",
                    "station_sequence",
                ]
            ) as batch:

                for row in csv.DictReader(file):

                    batch.put_item(Item=convert(row))

                    imported += 1

                    if imported % 10000 == 0:
                        print(
                            f"Processed: {imported}/{EXPECTED_ROWS}",
                            flush=True,
                        )

        require(
            imported == EXPECTED_ROWS,
            "Incomplete historical import",
        )

    else:
        print(
            "Historical table already has expected count",
            flush=True,
        )

    actual_count = database_count()

    require(
        actual_count == EXPECTED_ROWS,
        f"Database count mismatch: {actual_count}",
    )

    result = table.get_item(
        Key={
            "train_number": sample["train_number"],
            "station_sequence": sample["station_sequence"],
        },
        ConsistentRead=True,
    )

    require(
        result.get("Item") == sample,
        "Historical sample verification failed",
    )

    from boto3.dynamodb.conditions import Key

    route = table.query(
        KeyConditionExpression=Key(
            "train_number"
        ).eq(sample["train_number"]),
        ConsistentRead=True,
    )

    require(
        route["Count"] > 1,
        "Historical train query failed",
    )

    station = table.query(
        IndexName="StationDepartureIndex",
        KeyConditionExpression=Key(
            "station_code"
        ).eq(sample["station_code"]),
        Limit=1,
    )

    require(
        station["Count"] > 0,
        "Historical station index query failed",
    )

    print(
        f"PASS: Database records: {actual_count}",
        flush=True,
    )

    print("PASS: Sample record equality", flush=True)
    print("PASS: Historical train query", flush=True)
    print("PASS: Station departure index", flush=True)

    print("DATABASE BOOTSTRAP COMPLETE", flush=True)


if __name__ == "__main__":
    main()