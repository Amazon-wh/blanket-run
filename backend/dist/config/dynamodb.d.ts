import { DynamoDBDocumentClient, type DeleteCommandInput, type GetCommandInput, type PutCommandInput, type QueryCommandInput, type TransactWriteCommandInput, type UpdateCommandInput } from '@aws-sdk/lib-dynamodb';
import type { ItemType } from '../types/common.types';
export declare const DYNAMODB_INDEXES: {
    readonly GSI1: {
        readonly name: "GSI1";
        readonly pk: "GSI1PK";
        readonly sk: "GSI1SK";
    };
    readonly GSI2: {
        readonly name: "GSI2";
        readonly pk: "GSI2PK";
        readonly sk: "GSI2SK";
    };
    readonly GSI3: {
        readonly name: "GSI3";
        readonly pk: "GSI3PK";
        readonly sk: "GSI3SK";
    };
};
export declare const KeyBuilder: {
    readonly user: (userId: string) => {
        PK: string;
        SK: string;
    };
    readonly centre: (centreId: string) => {
        PK: string;
        SK: string;
    };
    readonly centreStock: (centreId: string, itemType: ItemType) => {
        PK: string;
        SK: string;
    };
    readonly stockMovement: (centreId: string, isoTimestamp: string, movementId: string) => {
        PK: string;
        SK: string;
    };
    readonly stockSourceGuard: (centreId: string, sourceType: "DONATION" | "ADJUSTMENT", sourceId: string, itemType: ItemType) => {
        PK: string;
        SK: string;
    };
    readonly donation: (donationId: string) => {
        PK: string;
        SK: string;
    };
    readonly donationEvent: (donationId: string, isoTimestamp: string, eventId: string) => {
        PK: string;
        SK: string;
    };
    readonly shelter: (shelterId: string) => {
        PK: string;
        SK: string;
    };
    readonly shelterRequest: (shelterId: string, requestId: string) => {
        PK: string;
        SK: string;
    };
    readonly requestLookup: (requestId: string) => {
        PK: string;
        SK: string;
    };
    readonly volunteer: (volunteerId: string) => {
        PK: string;
        SK: string;
    };
    readonly volunteerTask: (volunteerId: string, taskId: string) => {
        PK: string;
        SK: string;
    };
    readonly bundle: (bundleId: string) => {
        PK: string;
        SK: string;
    };
    readonly reservation: (reservationId: string) => {
        PK: string;
        SK: string;
    };
    readonly reservationEvent: (reservationId: string, isoTimestamp: string, eventId: string) => {
        PK: string;
        SK: string;
    };
    readonly delivery: (deliveryId: string) => {
        PK: string;
        SK: string;
    };
    readonly deliveryEvent: (deliveryId: string, isoTimestamp: string, eventId: string) => {
        PK: string;
        SK: string;
    };
    readonly idempotency: (actorId: string, operation: string, key: string) => {
        PK: string;
        SK: string;
    };
};
export declare function getDynamoDocumentClient(): DynamoDBDocumentClient;
export declare function resetDynamoDocumentClient(): void;
export declare function getTableName(): string;
export interface TransactionCancellationReasonInfo {
    code?: string;
    message?: string;
}
export declare function getTransactionCancellationReasons(error: unknown): TransactionCancellationReasonInfo[] | null;
export declare function isConditionalFailureReason(reasons: TransactionCancellationReasonInfo[] | null, index: number): boolean;
export declare function isConditionalCheckFailure(error: unknown): boolean;
/**
 * Reusable DynamoDB single-table data access layer.
 * Intentionally omits Scan operations to enforce key/GSI-based access patterns.
 */
export declare class DynamoRepository {
    private readonly docClient;
    private readonly tableName;
    constructor(docClient?: DynamoDBDocumentClient, tableName?: string);
    getTableName(): string;
    getItem<T extends Record<string, unknown>>(key: {
        PK: string;
        SK: string;
    }, options?: Omit<GetCommandInput, 'TableName' | 'Key'>): Promise<T | null>;
    putItem<T extends Record<string, unknown>>(item: T, options?: Omit<PutCommandInput, 'TableName' | 'Item'>): Promise<void>;
    updateItem(key: {
        PK: string;
        SK: string;
    }, options: Omit<UpdateCommandInput, 'TableName' | 'Key'>): Promise<import("@aws-sdk/lib-dynamodb").UpdateCommandOutput>;
    deleteItem(key: {
        PK: string;
        SK: string;
    }, options?: Omit<DeleteCommandInput, 'TableName' | 'Key'>): Promise<void>;
    queryItems<T extends Record<string, unknown>>(input: Omit<QueryCommandInput, 'TableName'>): Promise<{
        items: T[];
        lastEvaluatedKey?: Record<string, unknown>;
    }>;
    transactWrite(transactItems: NonNullable<TransactWriteCommandInput['TransactItems']>, clientRequestToken?: string): Promise<void>;
    checkTableConnectivity(): Promise<boolean>;
}
