import {
  ConditionalCheckFailedException,
  DescribeTableCommand,
  TransactionCanceledException,
} from '@aws-sdk/client-dynamodb';
import {
  DeleteCommand,
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand,
  type DeleteCommandInput,
  type GetCommandInput,
  type PutCommandInput,
  type QueryCommandInput,
  type TransactWriteCommandInput,
  type UpdateCommandInput,
} from '@aws-sdk/lib-dynamodb';
import { getDynamoDBClient } from './aws';
import { getEnv } from './env';
import type { ItemType } from '../types/common.types';

export const DYNAMODB_INDEXES = {
  GSI1: { name: 'GSI1', pk: 'GSI1PK', sk: 'GSI1SK' },
  GSI2: { name: 'GSI2', pk: 'GSI2PK', sk: 'GSI2SK' },
  GSI3: { name: 'GSI3', pk: 'GSI3PK', sk: 'GSI3SK' },
} as const;

export const KeyBuilder = {
  user: (userId: string) => ({ PK: `USER#${userId}`, SK: 'PROFILE' }),
  centre: (centreId: string) => ({ PK: `CENTER#${centreId}`, SK: 'PROFILE' }),
  centreStock: (centreId: string, itemType: ItemType) => ({
    PK: `CENTER#${centreId}`,
    SK: `STOCK#${itemType}`,
  }),
  stockMovement: (centreId: string, isoTimestamp: string, movementId: string) => ({
    PK: `CENTER#${centreId}`,
    SK: `MOVEMENT#${isoTimestamp}#${movementId}`,
  }),
  stockSourceGuard: (
    centreId: string,
    sourceType: 'DONATION' | 'ADJUSTMENT',
    sourceId: string,
    itemType: ItemType,
  ) => ({
    PK: `CENTER#${centreId}`,
    SK: `STOCK_SOURCE#${sourceType}#${sourceId}#${itemType}`,
  }),
  donation: (donationId: string) => ({ PK: `DONATION#${donationId}`, SK: 'META' }),
  donationEvent: (donationId: string, isoTimestamp: string, eventId: string) => ({
    PK: `DONATION#${donationId}`,
    SK: `EVENT#${isoTimestamp}#${eventId}`,
  }),
  shelter: (shelterId: string) => ({ PK: `SHELTER#${shelterId}`, SK: 'PROFILE' }),
  shelterRequest: (shelterId: string, requestId: string) => ({
    PK: `SHELTER#${shelterId}`,
    SK: `REQUEST#${requestId}`,
  }),
  requestLookup: (requestId: string) => ({
    PK: `REQUEST#${requestId}`,
    SK: 'META',
  }),
  volunteer: (volunteerId: string) => ({ PK: `VOLUNTEER#${volunteerId}`, SK: 'PROFILE' }),
  volunteerTask: (volunteerId: string, taskId: string) => ({
    PK: `VOLUNTEER#${volunteerId}`,
    SK: `TASK#${taskId}`,
  }),
  bundle: (bundleId: string) => ({ PK: `BUNDLE#${bundleId}`, SK: 'META' }),
  qrToken: (qrTokenId: string) => ({ PK: `QRTOKEN#${qrTokenId}`, SK: 'META' }),
  reservation: (reservationId: string) => ({ PK: `RESERVATION#${reservationId}`, SK: 'META' }),
  delivery: (deliveryId: string) => ({ PK: `DELIVERY#${deliveryId}`, SK: 'META' }),
  connection: (connectionId: string) => ({ PK: `CONNECTION#${connectionId}`, SK: 'METADATA' }),
  roomMembership: (room: string, connectionId: string) => ({
    PK: `ROOM#${room}`,
    SK: `CONNECTION#${connectionId}`,
  }),
  eventIdempotency: (eventId: string, consumer: string) => ({
    PK: `IDEMPOTENCY#EVENT#${eventId}`,
    SK: `CONSUMER#${consumer}`,
  }),
  heatmapCell: (geohash: string) => ({
    PK: `HEATMAP#CELL#${geohash}`,
    SK: 'SUMMARY',
  }),
  heatmapContribution: (geohash: string, eventId: string, consumer: string) => ({
    PK: `HEATMAP#CELL#${geohash}`,
    SK: `CONTRIBUTION#${consumer}#${eventId}`,
  }),
  notification: (userId: string, isoTimestamp: string, eventId: string) => ({
    PK: `NOTIFICATION#${userId}`,
    SK: `EVENT#${isoTimestamp}#${eventId}`,
  }),
  rateLimit: (category: string, identifierHash: string, windowStartSec: number) => ({
    PK: `RATELIMIT#${category}#${identifierHash}`,
    SK: `WINDOW#${windowStartSec}`,
  }),
} as const;

let docClientInstance: DynamoDBDocumentClient | undefined;

export function getDynamoDocumentClient(): DynamoDBDocumentClient {
  if (!docClientInstance) {
    docClientInstance = DynamoDBDocumentClient.from(getDynamoDBClient(), {
      marshallOptions: {
        removeUndefinedValues: true,
        convertEmptyValues: false,
      },
      unmarshallOptions: {
        wrapNumbers: false,
      },
    });
  }
  return docClientInstance;
}

export function resetDynamoDocumentClient(): void {
  docClientInstance = undefined;
}

export function getTableName(): string {
  return getEnv().DYNAMODB_TABLE;
}

export function isConditionalCheckFailure(error: unknown): boolean {
  return (
    error instanceof ConditionalCheckFailedException ||
    error instanceof TransactionCanceledException ||
    (typeof error === 'object' &&
      error !== null &&
      'name' in error &&
      (error.name === 'ConditionalCheckFailedException' ||
        error.name === 'TransactionCanceledException'))
  );
}

/**
 * Reusable DynamoDB single-table data access layer.
 * Intentionally omits Scan operations to enforce key/GSI-based access patterns.
 */
export class DynamoRepository {
  private readonly docClient: DynamoDBDocumentClient;
  private readonly tableName: string;

  constructor(docClient = getDynamoDocumentClient(), tableName = getTableName()) {
    this.docClient = docClient;
    this.tableName = tableName;
  }

  getTableName(): string {
    return this.tableName;
  }

  async getItem<T extends Record<string, unknown>>(
    key: { PK: string; SK: string },
    options?: Omit<GetCommandInput, 'TableName' | 'Key'>,
  ): Promise<T | null> {
    const result = await this.docClient.send(
      new GetCommand({
        TableName: this.tableName,
        Key: key,
        ...options,
      }),
    );
    return (result.Item as T | undefined) ?? null;
  }

  async putItem<T extends Record<string, unknown>>(
    item: T,
    options?: Omit<PutCommandInput, 'TableName' | 'Item'>,
  ): Promise<void> {
    await this.docClient.send(
      new PutCommand({
        TableName: this.tableName,
        Item: item,
        ...options,
      }),
    );
  }

  async updateItem(
    key: { PK: string; SK: string },
    options: Omit<UpdateCommandInput, 'TableName' | 'Key'>,
  ) {
    return this.docClient.send(
      new UpdateCommand({
        TableName: this.tableName,
        Key: key,
        ...options,
      }),
    );
  }

  async deleteItem(
    key: { PK: string; SK: string },
    options?: Omit<DeleteCommandInput, 'TableName' | 'Key'>,
  ): Promise<void> {
    await this.docClient.send(
      new DeleteCommand({
        TableName: this.tableName,
        Key: key,
        ...options,
      }),
    );
  }

  async queryItems<T extends Record<string, unknown>>(
    input: Omit<QueryCommandInput, 'TableName'>,
  ): Promise<{ items: T[]; lastEvaluatedKey?: Record<string, unknown> }> {
    const result = await this.docClient.send(
      new QueryCommand({
        TableName: this.tableName,
        ...input,
      }),
    );
    return {
      items: (result.Items as T[] | undefined) ?? [],
      lastEvaluatedKey: result.LastEvaluatedKey,
    };
  }

  async transactWrite(
    transactItems: NonNullable<TransactWriteCommandInput['TransactItems']>,
    clientRequestToken?: string,
  ): Promise<void> {
    await this.docClient.send(
      new TransactWriteCommand({
        TransactItems: transactItems,
        ClientRequestToken: clientRequestToken,
      }),
    );
  }

  async checkTableConnectivity(): Promise<boolean> {
    const client = getDynamoDBClient();
    const res = await client.send(
      new DescribeTableCommand({
        TableName: this.tableName,
      }),
    );
    return res.Table?.TableStatus === 'ACTIVE';
  }
}
