import fs from 'fs';
import path from 'path';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DeleteCommand,
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb';
import { env } from '../../config/env';

export interface DynamoItem {
  PK: string;
  SK: string;
  GSI1PK?: string;
  GSI1SK?: string;
  GSI2PK?: string;
  GSI2SK?: string;
  TTL?: number;
  entityType: string;
  [key: string]: unknown;
}

export interface QueryOptions {
  pk: string;
  skPrefix?: string;
  indexName?: 'GSI1' | 'GSI2';
  scanIndexForward?: boolean;
  limit?: number;
}

export interface IDynamoStore {
  getItem<T extends DynamoItem>(pk: string, sk: string): Promise<T | null>;
  putItem<T extends DynamoItem>(item: T, conditionNotExists?: boolean): Promise<boolean>;
  deleteItem(pk: string, sk: string): Promise<void>;
  queryItems<T extends DynamoItem>(options: QueryOptions): Promise<T[]>;
  updateAttributes(pk: string, sk: string, updates: Record<string, unknown>): Promise<DynamoItem | null>;
  clearAllForTests?(): Promise<void>;
}

/**
 * Local JSON-backed DynamoDB-semantics store so the full single-table design
 * (PK, SK, GSI1, GSI2, TTL, conditional writes) works identically in development
 * without requiring AWS credentials or Docker, while remaining 100% swappable
 * to AWS DynamoDB via DYNAMODB_MODE=aws.
 */
class LocalDynamoStore implements IDynamoStore {
  private items = new Map<string, DynamoItem>();
  private readonly filePath: string;
  private readonly persistToDisk: boolean;

  constructor(filePath: string, persistToDisk = true) {
    this.filePath = filePath;
    this.persistToDisk = persistToDisk;
    if (this.persistToDisk) {
      this.loadFromDisk();
    }
  }

  private compositeKey(pk: string, sk: string): string {
    return `${pk}\u0000${sk}`;
  }

  private isExpired(item: DynamoItem): boolean {
    if (typeof item.TTL !== 'number') return false;
    return item.TTL <= Math.floor(Date.now() / 1000);
  }

  private loadFromDisk(): void {
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, 'utf-8');
        const parsed = JSON.parse(raw) as DynamoItem[];
        for (const item of parsed) {
          if (!this.isExpired(item)) {
            this.items.set(this.compositeKey(item.PK, item.SK), item);
          }
        }
      }
    } catch {
      this.items.clear();
    }
  }

  private flushToDisk(): void {
    if (!this.persistToDisk) return;
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const active: DynamoItem[] = [];
    for (const [k, item] of this.items.entries()) {
      if (this.isExpired(item)) {
        this.items.delete(k);
      } else {
        active.push(item);
      }
    }
    fs.writeFileSync(this.filePath, JSON.stringify(active, null, 2), 'utf-8');
  }

  async getItem<T extends DynamoItem>(pk: string, sk: string): Promise<T | null> {
    const key = this.compositeKey(pk, sk);
    const item = this.items.get(key);
    if (!item) return null;
    if (this.isExpired(item)) {
      this.items.delete(key);
      this.flushToDisk();
      return null;
    }
    return structuredClone(item) as T;
  }

  async putItem<T extends DynamoItem>(item: T, conditionNotExists = false): Promise<boolean> {
    const key = this.compositeKey(item.PK, item.SK);
    const existing = this.items.get(key);
    if (conditionNotExists && existing && !this.isExpired(existing)) {
      return false;
    }
    this.items.set(key, structuredClone(item));
    this.flushToDisk();
    return true;
  }

  async deleteItem(pk: string, sk: string): Promise<void> {
    this.items.delete(this.compositeKey(pk, sk));
    this.flushToDisk();
  }

  async queryItems<T extends DynamoItem>(options: QueryOptions): Promise<T[]> {
    const pkAttr =
      options.indexName === 'GSI1'
        ? 'GSI1PK'
        : options.indexName === 'GSI2'
          ? 'GSI2PK'
          : 'PK';
    const skAttr =
      options.indexName === 'GSI1'
        ? 'GSI1SK'
        : options.indexName === 'GSI2'
          ? 'GSI2SK'
          : 'SK';

    const results: T[] = [];
    for (const [key, item] of this.items.entries()) {
      if (this.isExpired(item)) {
        this.items.delete(key);
        continue;
      }
      if (item[pkAttr] !== options.pk) continue;
      if (options.skPrefix) {
        const skVal = String(item[skAttr] ?? '');
        if (!skVal.startsWith(options.skPrefix)) continue;
      }
      results.push(structuredClone(item) as T);
    }

    results.sort((a, b) => {
      const sa = String(a[skAttr] ?? '');
      const sb = String(b[skAttr] ?? '');
      return options.scanIndexForward === false ? sb.localeCompare(sa) : sa.localeCompare(sb);
    });

    if (options.limit && options.limit > 0) {
      return results.slice(0, options.limit);
    }
    return results;
  }

  async updateAttributes(
    pk: string,
    sk: string,
    updates: Record<string, unknown>,
  ): Promise<DynamoItem | null> {
    const existing = await this.getItem(pk, sk);
    if (!existing) return null;
    const updated: DynamoItem = { ...existing, ...updates };
    this.items.set(this.compositeKey(pk, sk), updated);
    this.flushToDisk();
    return structuredClone(updated);
  }

  async clearAllForTests(): Promise<void> {
    this.items.clear();
    if (this.persistToDisk && fs.existsSync(this.filePath)) {
      fs.unlinkSync(this.filePath);
    }
  }
}

class AwsDynamoStore implements IDynamoStore {
  private readonly docClient: DynamoDBDocumentClient;
  private readonly tableName: string;

  constructor() {
    const endpoint = env.dynamoDbEndpoint;

    const isLocalEndpoint = endpoint
      ? ['localhost', '127.0.0.1', '[::1]'].includes(
          new URL(endpoint).hostname,
        )
      : false;

    const client = new DynamoDBClient({
      region: env.awsRegion,
      ...(endpoint ? { endpoint } : {}),
      ...(isLocalEndpoint
        ? {
            credentials: {
              accessKeyId: 'local',
              secretAccessKey: 'local',
            },
          }
        : {}),
    });

    this.docClient = DynamoDBDocumentClient.from(client, {
      marshallOptions: {
        removeUndefinedValues: true,
      },
    });

    this.tableName = env.dynamoDbTableName;
  }

  private isExpired(item: DynamoItem): boolean {
    return (
      typeof item.TTL === 'number' &&
      item.TTL <= Math.floor(Date.now() / 1000)
    );
  }

  private isConditionalFailure(err: unknown): boolean {
    return (
      typeof err === 'object' &&
      err !== null &&
      'name' in err &&
      (err as { name: string }).name ===
        'ConditionalCheckFailedException'
    );
  }

  async getItem<T extends DynamoItem>(
    pk: string,
    sk: string,
  ): Promise<T | null> {
    const res = await this.docClient.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { PK: pk, SK: sk },
        ConsistentRead: true,
      }),
    );

    const item = res.Item as T | undefined;

    if (!item || this.isExpired(item)) {
      return null;
    }

    return item;
  }

  async putItem<T extends DynamoItem>(
    item: T,
    conditionNotExists = false,
  ): Promise<boolean> {
    try {
      await this.docClient.send(
        new PutCommand({
          TableName: this.tableName,
          Item: item,
          ...(conditionNotExists
            ? {
                ConditionExpression:
                  'attribute_not_exists(#pk) OR #ttl <= :now',
                ExpressionAttributeNames: {
                  '#pk': 'PK',
                  '#ttl': 'TTL',
                },
                ExpressionAttributeValues: {
                  ':now': Math.floor(Date.now() / 1000),
                },
              }
            : {}),
        }),
      );

      return true;
    } catch (err: unknown) {
      if (
        conditionNotExists &&
        this.isConditionalFailure(err)
      ) {
        return false;
      }

      throw err;
    }
  }

  async deleteItem(
    pk: string,
    sk: string,
  ): Promise<void> {
    await this.docClient.send(
      new DeleteCommand({
        TableName: this.tableName,
        Key: { PK: pk, SK: sk },
      }),
    );
  }

  async queryItems<T extends DynamoItem>(
    options: QueryOptions,
  ): Promise<T[]> {
    const pkAttr =
      options.indexName === 'GSI1'
        ? 'GSI1PK'
        : options.indexName === 'GSI2'
          ? 'GSI2PK'
          : 'PK';

    const skAttr =
      options.indexName === 'GSI1'
        ? 'GSI1SK'
        : options.indexName === 'GSI2'
          ? 'GSI2SK'
          : 'SK';

    const exprNames: Record<string, string> = {
      '#pk': pkAttr,
      '#ttl': 'TTL',
    };

    const exprValues: Record<string, unknown> = {
      ':pk': options.pk,
      ':now': Math.floor(Date.now() / 1000),
    };

    let keyCond = '#pk = :pk';

    if (options.skPrefix) {
      exprNames['#sk'] = skAttr;
      exprValues[':skPrefix'] = options.skPrefix;

      keyCond += ' AND begins_with(#sk, :skPrefix)';
    }

    const results: T[] = [];

    const requestedLimit =
      options.limit && options.limit > 0
        ? options.limit
        : undefined;

    let lastKey: Record<string, any> | undefined;

    do {
      const remaining =
        requestedLimit !== undefined
          ? requestedLimit - results.length
          : undefined;

      if (remaining !== undefined && remaining <= 0) {
        break;
      }

      const res = await this.docClient.send(
        new QueryCommand({
          TableName: this.tableName,
          IndexName: options.indexName,
          KeyConditionExpression: keyCond,
          FilterExpression:
            'attribute_not_exists(#ttl) OR #ttl > :now',
          ExpressionAttributeNames: exprNames,
          ExpressionAttributeValues: exprValues,
          ScanIndexForward:
            options.scanIndexForward ?? true,
          ExclusiveStartKey: lastKey,
          Limit: remaining,
          ...(options.indexName
            ? {}
            : { ConsistentRead: true }),
        }),
      );

      const items = (res.Items ?? []) as T[];

      results.push(
        ...items.filter((item) => !this.isExpired(item)),
      );

      lastKey = res.LastEvaluatedKey;

    } while (
      lastKey &&
      Object.keys(lastKey).length > 0
    );

    return requestedLimit !== undefined
      ? results.slice(0, requestedLimit)
      : results;
  }

  async updateAttributes(
    pk: string,
    sk: string,
    updates: Record<string, unknown>,
  ): Promise<DynamoItem | null> {
    const entries = Object.entries(updates).filter(
      ([key, value]) =>
        value !== undefined &&
        key !== 'PK' &&
        key !== 'SK',
    );

    if (entries.length === 0) {
      return this.getItem(pk, sk);
    }

    const names: Record<string, string> = {
      '#pk': 'PK',
      '#ttl': 'TTL',
    };

    const values: Record<string, unknown> = {
      ':now': Math.floor(Date.now() / 1000),
    };

    const clauses: string[] = [];

    entries.forEach(([key, value], index) => {
      const nameKey = `#k${index}`;
      const valueKey = `:v${index}`;

      names[nameKey] = key;
      values[valueKey] = value;

      clauses.push(`${nameKey} = ${valueKey}`);
    });

    try {
      const res = await this.docClient.send(
        new UpdateCommand({
          TableName: this.tableName,
          Key: { PK: pk, SK: sk },
          UpdateExpression: `SET ${clauses.join(', ')}`,
          ConditionExpression:
            'attribute_exists(#pk) AND ' +
            '(attribute_not_exists(#ttl) OR #ttl > :now)',
          ExpressionAttributeNames: names,
          ExpressionAttributeValues: values,
          ReturnValues: 'ALL_NEW',
        }),
      );

      const item = res.Attributes as DynamoItem | undefined;

      return item && !this.isExpired(item)
        ? item
        : null;

    } catch (err: unknown) {
      if (this.isConditionalFailure(err)) {
        return null;
      }

      throw err;
    }
  }
}

export const dynamoStore: IDynamoStore =
  env.isTest
    ? new LocalDynamoStore(
        env.dynamoDbLocalFilePath,
        false,
      )
    : env.dynamoDbMode === 'aws'
      ? new AwsDynamoStore()
      : new LocalDynamoStore(
          env.dynamoDbLocalFilePath,
          true,
        );
