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
  reservation: (reservationId: string) => ({ PK: `RESERVATION#${reservationId}`, SK: 'META' }),
  reservationEvent: (reservationId: string, isoTimestamp: string, eventId: string) => ({
    PK: `RESERVATION#${reservationId}`,
    SK: `EVENT#${isoTimestamp}#${eventId}`,
  }),
  delivery: (deliveryId: string) => ({ PK: `DELIVERY#${deliveryId}`, SK: 'META' }),
  deliveryEvent: (deliveryId: string, isoTimestamp: string, eventId: string) => ({
    PK: `DELIVERY#${deliveryId}`,
    SK: `EVENT#${isoTimestamp}#${eventId}`,
  }),
  idempotency: (actorId: string, operation: string, key: string) => ({
    PK: `IDEMPOTENCY#${actorId}#${operation}`,
    SK: `KEY#${key}`,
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

export interface TransactionCancellationReasonInfo {
  code?: string;
  message?: string;
}

export function getTransactionCancellationReasons(
  error: unknown,
): TransactionCancellationReasonInfo[] | null {
  if (typeof error !== 'object' || error === null) {
    return null;
  }
  const maybeError = error as {
    name?: string;
    CancellationReasons?: Array<{ Code?: string; Message?: string }>;
  };
  const isCanceled =
    error instanceof TransactionCanceledException ||
    maybeError.name === 'TransactionCanceledException';
  if (!isCanceled) {
    return null;
  }
  if (!Array.isArray(maybeError.CancellationReasons)) {
    return [];
  }
  return maybeError.CancellationReasons.map((reason) => ({
    code: reason.Code,
    message: reason.Message,
  }));
}

export function isConditionalFailureReason(
  reasons: TransactionCancellationReasonInfo[] | null,
  index: number,
): boolean {
  if (!reasons || index < 0 || index >= reasons.length) {
    return false;
  }
  return reasons[index]?.code === 'ConditionalCheckFailed';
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
