import { DYNAMODB_INDEXES, DynamoRepository, KeyBuilder } from '../../config/dynamodb';
import { analyticsKeys } from './analytics.keys';

const PAGE_SIZE = 100;

async function queryAll(db: DynamoRepository, input: {
  IndexName?: string; KeyConditionExpression: string; ExpressionAttributeValues: Record<string, unknown>;
}) {
  const items: Record<string, unknown>[] = [];
  let cursor: Record<string, unknown> | undefined;
  do {
    const page = await db.queryItems<Record<string, unknown>>({
      ...input, Limit: PAGE_SIZE, ...(cursor ? { ExclusiveStartKey: cursor } : {}),
    });
    items.push(...page.items);
    cursor = page.lastEvaluatedKey;
  } while (cursor);
  return items;
}

export class AnalyticsRepository {
  constructor(readonly db = new DynamoRepository()) {}

  listActiveCentres() {
    return queryAll(this.db, {
      IndexName: DYNAMODB_INDEXES.GSI1.name,
      KeyConditionExpression: 'GSI1PK = :pk',
      ExpressionAttributeValues: { ':pk': analyticsKeys.activeCentres },
    });
  }

  listActiveShelters() {
    return queryAll(this.db, {
      IndexName: DYNAMODB_INDEXES.GSI1.name,
      KeyConditionExpression: 'GSI1PK = :pk',
      ExpressionAttributeValues: { ':pk': analyticsKeys.activeShelters },
    });
  }

  listOpenRequests() {
    return queryAll(this.db, {
      IndexName: DYNAMODB_INDEXES.GSI1.name,
      KeyConditionExpression: 'GSI1PK = :pk',
      ExpressionAttributeValues: { ':pk': analyticsKeys.openRequests },
    });
  }

  listActiveDeliveries() {
    return queryAll(this.db, {
      IndexName: DYNAMODB_INDEXES.GSI1.name,
      KeyConditionExpression: 'GSI1PK = :pk',
      ExpressionAttributeValues: { ':pk': analyticsKeys.activeDeliveries },
    });
  }

  async listRequestsForShelter(shelterId: string) {
    return queryAll(this.db, {
      KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
      ExpressionAttributeValues: { ':pk': `SHELTER#${shelterId}`, ':prefix': 'REQUEST#' },
    });
  }

  async listStockForCentre(centerId: string) {
    const result = await this.db.queryItems<Record<string, unknown>>({
      KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
      ExpressionAttributeValues: { ':pk': `CENTER#${centerId}`, ':prefix': 'STOCK#' },
    });
    return result.items;
  }

  listAllocations(requestId: string) {
    return queryAll(this.db, {
      KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
      ExpressionAttributeValues: { ':pk': `REQUEST#${requestId}`, ':prefix': 'ALLOCATION#' },
    });
  }

  listAllocationHistory(requestId: string) {
    return queryAll(this.db, {
      KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
      ExpressionAttributeValues: { ':pk': `REQUEST#${requestId}`, ':prefix': 'ALLOCATION_HISTORY#' },
    });
  }

  async getDelivery(deliveryId: string) {
    return this.db.getItem<Record<string, unknown>>(KeyBuilder.delivery(deliveryId));
  }

  async listMovementsForCentre(centerId: string) {
    return queryAll(this.db, {
      KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
      ExpressionAttributeValues: { ':pk': `CENTER#${centerId}`, ':prefix': 'MOVEMENT#' },
    });
  }
}

