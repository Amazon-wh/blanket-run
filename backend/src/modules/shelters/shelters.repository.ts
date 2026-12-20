import type { TransactWriteCommandInput } from '@aws-sdk/lib-dynamodb';
import { DYNAMODB_INDEXES, DynamoRepository, KeyBuilder } from '../../config/dynamodb';
import type { ItemType, RequestStatus, RequestUrgency } from '../../types/common.types';
import type {
  RequestLineItem,
  ShelterContact,
  ShelterProfile,
  ShelterRequestRecord,
} from './shelters.types';

type TransactItem = NonNullable<TransactWriteCommandInput['TransactItems']>[number];

function mapShelter(item: Record<string, unknown>): ShelterProfile {
  return {
    shelterId: String(item.shelterId ?? ''),
    operatorUserId: String(item.operatorUserId ?? ''),
    name: String(item.name ?? ''),
    location: String(item.location ?? ''),
    latitude: Number(item.latitude ?? 0),
    longitude: Number(item.longitude ?? 0),
    geohash: String(item.geohash ?? ''),
    ...(item.contact ? { contact: item.contact as ShelterContact } : {}),
    status: (item.status as 'ACTIVE' | 'INACTIVE') ?? 'ACTIVE',
    createdAt: String(item.createdAt ?? ''),
    updatedAt: String(item.updatedAt ?? ''),
  };
}

function mapShelterRequest(item: Record<string, unknown>): ShelterRequestRecord {
  return {
    requestId: String(item.requestId ?? ''),
    shelterId: String(item.shelterId ?? ''),
    createdBy: String(item.createdBy ?? ''),
    items: (item.items as RequestLineItem[]) ?? [],
    itemTypes: (item.itemTypes as ItemType[]) ?? [],
    urgency: item.urgency as RequestUrgency,
    status: item.status as RequestStatus,
    ...(typeof item.notes === 'string' ? { notes: item.notes } : {}),
    createdAt: String(item.createdAt ?? ''),
    updatedAt: String(item.updatedAt ?? ''),
    ...(typeof item.cancelledAt === 'string' ? { cancelledAt: item.cancelledAt } : {}),
    ...(typeof item.cancelledBy === 'string' ? { cancelledBy: item.cancelledBy } : {}),
    ...(typeof item.cancellationReason === 'string'
      ? { cancellationReason: item.cancellationReason }
      : {}),
  };
}

export class SheltersRepository {
  private readonly db: DynamoRepository;

  constructor(db = new DynamoRepository()) {
    this.db = db;
  }

  async createShelter(shelter: ShelterProfile): Promise<void> {
    const key = KeyBuilder.shelter(shelter.shelterId);
    await this.db.putItem(
      {
        ...key,
        entityType: 'SHELTER',
        GSI2PK: `GEO#${shelter.geohash}`,
        GSI2SK: `SHELTER#${shelter.shelterId}`,
        ...shelter,
      },
      {
        ConditionExpression: 'attribute_not_exists(PK)',
      },
    );
  }

  async getShelterById(shelterId: string): Promise<ShelterProfile | null> {
    const item = await this.db.getItem<Record<string, unknown>>(KeyBuilder.shelter(shelterId));
    return item ? mapShelter(item) : null;
  }

  async createRequest(request: ShelterRequestRecord): Promise<void> {
    const tableName = this.db.getTableName();
    const requestKey = KeyBuilder.shelterRequest(request.shelterId, request.requestId);
    const lookupKey = KeyBuilder.requestLookup(request.requestId);

    await this.db.transactWrite([
      {
        Put: {
          TableName: tableName,
          Item: {
            ...requestKey,
            entityType: 'SHELTER_REQUEST',
            GSI1PK: 'REQUEST#OPEN',
            GSI1SK: `${request.urgency}#${request.createdAt}#${request.requestId}`,
            ...request,
          },
          ConditionExpression: 'attribute_not_exists(PK)',
        },
      },
      {
        Put: {
          TableName: tableName,
          Item: {
            ...lookupKey,
            entityType: 'REQUEST_LOOKUP',
            requestId: request.requestId,
            shelterId: request.shelterId,
            createdAt: request.createdAt,
          },
          ConditionExpression: 'attribute_not_exists(PK)',
        },
      },
    ]);
  }

  async getRequestById(requestId: string): Promise<ShelterRequestRecord | null> {
    const lookup = await this.db.getItem<Record<string, unknown>>(
      KeyBuilder.requestLookup(requestId),
    );
    if (!lookup || typeof lookup.shelterId !== 'string') {
      return null;
    }

    const item = await this.db.getItem<Record<string, unknown>>(
      KeyBuilder.shelterRequest(lookup.shelterId, requestId),
    );
    return item ? mapShelterRequest(item) : null;
  }

  async queryOpenRequestsByUrgency(params: {
    urgency: RequestUrgency;
    itemType?: ItemType;
    limit: number;
    exclusiveStartKey?: Record<string, unknown>;
  }): Promise<{ items: ShelterRequestRecord[]; lastEvaluatedKey?: Record<string, unknown> }> {
    const exprValues: Record<string, unknown> = {
      ':pk': 'REQUEST#OPEN',
      ':skPrefix': `${params.urgency}#`,
    };

    let filterExpression: string | undefined;
    if (params.itemType) {
      filterExpression = 'contains(itemTypes, :itemType)';
      exprValues[':itemType'] = params.itemType;
    }

    const result = await this.db.queryItems<Record<string, unknown>>({
      IndexName: DYNAMODB_INDEXES.GSI1.name,
      KeyConditionExpression: 'GSI1PK = :pk AND begins_with(GSI1SK, :skPrefix)',
      ...(filterExpression ? { FilterExpression: filterExpression } : {}),
      ExpressionAttributeValues: exprValues,
      ScanIndexForward: true,
      Limit: params.limit,
      ExclusiveStartKey: params.exclusiveStartKey,
    });

    return {
      items: result.items.map(mapShelterRequest),
      lastEvaluatedKey: result.lastEvaluatedKey,
    };
  }

  async updateRequest(params: {
    shelterId: string;
    requestId: string;
    expectedStatus: RequestStatus;
    expectedUpdatedAt: string;
    items: RequestLineItem[];
    itemTypes: ItemType[];
    urgency: RequestUrgency;
    notes?: string;
    createdAt: string;
    updatedAt: string;
    keepInOpenIndex: boolean;
  }): Promise<void> {
    const key = KeyBuilder.shelterRequest(params.shelterId, params.requestId);
    const setParts = [
      'items = :items',
      'itemTypes = :itemTypes',
      'urgency = :urgency',
      'updatedAt = :updatedAt',
    ];
    const exprValues: Record<string, unknown> = {
      ':items': params.items,
      ':itemTypes': params.itemTypes,
      ':urgency': params.urgency,
      ':updatedAt': params.updatedAt,
      ':expectedStatus': params.expectedStatus,
      ':expectedUpdatedAt': params.expectedUpdatedAt,
    };

    if (params.notes !== undefined) {
      setParts.push('notes = :notes');
      exprValues[':notes'] = params.notes;
    }

    if (params.keepInOpenIndex) {
      setParts.push('GSI1PK = :gsi1pk', 'GSI1SK = :gsi1sk');
      exprValues[':gsi1pk'] = 'REQUEST#OPEN';
      exprValues[':gsi1sk'] = `${params.urgency}#${params.createdAt}#${params.requestId}`;
    }

    await this.db.updateItem(key, {
      UpdateExpression: `SET ${setParts.join(', ')}`,
      ConditionExpression:
        'attribute_exists(PK) AND #status = :expectedStatus AND updatedAt = :expectedUpdatedAt',
      ExpressionAttributeNames: { '#status': 'status' },
      ExpressionAttributeValues: exprValues,
    });
  }

  async cancelRequest(params: {
    shelterId: string;
    requestId: string;
    expectedStatus: RequestStatus;
    cancelledBy: string;
    cancelledAt: string;
    reason?: string;
  }): Promise<void> {
    const key = KeyBuilder.shelterRequest(params.shelterId, params.requestId);
    const setParts = [
      '#status = :cancelled',
      'cancelledBy = :cancelledBy',
      'cancelledAt = :cancelledAt',
      'updatedAt = :cancelledAt',
    ];
    const exprValues: Record<string, unknown> = {
      ':cancelled': 'CANCELLED',
      ':cancelledBy': params.cancelledBy,
      ':cancelledAt': params.cancelledAt,
      ':expectedStatus': params.expectedStatus,
    };

    if (params.reason !== undefined) {
      setParts.push('cancellationReason = :reason');
      exprValues[':reason'] = params.reason;
    }

    await this.db.updateItem(key, {
      UpdateExpression: `SET ${setParts.join(', ')} REMOVE GSI1PK, GSI1SK`,
      ConditionExpression: 'attribute_exists(PK) AND #status = :expectedStatus',
      ExpressionAttributeNames: { '#status': 'status' },
      ExpressionAttributeValues: exprValues,
    });
  }

  buildRequestStateUpdateTransactItem(params: {
    shelterId: string;
    requestId: string;
    expectedStatus: RequestStatus;
    expectedUpdatedAt: string;
    nextStatus: RequestStatus;
    items: RequestLineItem[];
    urgency: RequestUrgency;
    createdAt: string;
    updatedAt: string;
    keepInOpenIndex: boolean;
  }): TransactItem {
    const tableName = this.db.getTableName();
    const key = KeyBuilder.shelterRequest(params.shelterId, params.requestId);

    const setParts = ['#status = :nextStatus', 'items = :items', 'updatedAt = :updatedAt'];
    const exprValues: Record<string, unknown> = {
      ':nextStatus': params.nextStatus,
      ':items': params.items,
      ':updatedAt': params.updatedAt,
      ':expectedStatus': params.expectedStatus,
      ':expectedUpdatedAt': params.expectedUpdatedAt,
    };

    let updateExpression: string;
    if (params.keepInOpenIndex) {
      setParts.push('GSI1PK = :gsi1pk', 'GSI1SK = :gsi1sk');
      exprValues[':gsi1pk'] = 'REQUEST#OPEN';
      exprValues[':gsi1sk'] = `${params.urgency}#${params.createdAt}#${params.requestId}`;
      updateExpression = `SET ${setParts.join(', ')}`;
    } else {
      updateExpression = `SET ${setParts.join(', ')} REMOVE GSI1PK, GSI1SK`;
    }

    return {
      Update: {
        TableName: tableName,
        Key: key,
        UpdateExpression: updateExpression,
        ConditionExpression:
          'attribute_exists(PK) AND #status = :expectedStatus AND updatedAt = :expectedUpdatedAt',
        ExpressionAttributeNames: { '#status': 'status' },
        ExpressionAttributeValues: exprValues,
      },
    };
  }
}
