import type { TransactWriteCommandInput } from '@aws-sdk/lib-dynamodb';
import { DYNAMODB_INDEXES, DynamoRepository, KeyBuilder } from '../../config/dynamodb';
import type { DonationStatus } from '../../types/common.types';
import type { DonationItem, DonationOverview, DonationRecord } from './donations.types';

type TransactItem = NonNullable<TransactWriteCommandInput['TransactItems']>[number];

const overviewKey = (donationId: string) => ({ ...KeyBuilder.donation(donationId), SK: 'PHOTO_OVERVIEW' });

function mapDonationRecord(item: Record<string, unknown>): DonationRecord {
  return {
    donationId: String(item.donationId ?? ''),
    donorId: String(item.donorId ?? ''),
    items: (item.items as DonationItem[]) ?? [],
    fulfilmentMethod: item.fulfilmentMethod as DonationRecord['fulfilmentMethod'],
    ...(item.pickupLocation ? { pickupLocation: item.pickupLocation as DonationRecord['pickupLocation'] } : {}),
    ...(typeof item.pickupLabel === 'string' ? { pickupLabel: item.pickupLabel } : {}),
    ...(item.photoOverviewLanguage === 'hi' ? { photoOverviewLanguage: 'hi' as const } : {}),
    ...(item.photoOverview ? { photoOverview: item.photoOverview as DonationRecord['photoOverview'] } : {}),
    ...(item.photos ? { photos: item.photos as DonationRecord['photos'] } : {}),
    ...(typeof item.notes === 'string' ? { notes: item.notes } : {}),
    status: item.status as DonationStatus,
    ...(typeof item.centerId === 'string' ? { centerId: item.centerId } : {}),
    ...(typeof item.verifiedBy === 'string' ? { verifiedBy: item.verifiedBy } : {}),
    ...(typeof item.verifiedAt === 'string' ? { verifiedAt: item.verifiedAt } : {}),
    ...(item.acceptedItems ? { acceptedItems: item.acceptedItems as DonationItem[] } : {}),
    ...(item.rejectedItems
      ? { rejectedItems: item.rejectedItems as DonationRecord['rejectedItems'] }
      : {}),
    ...(typeof item.verificationNotes === 'string'
      ? { verificationNotes: item.verificationNotes }
      : {}),
    createdAt: String(item.createdAt ?? ''),
    updatedAt: String(item.updatedAt ?? ''),
  };
}

export class DonationsRepository {
  private readonly db: DynamoRepository;

  constructor(db = new DynamoRepository()) {
    this.db = db;
  }

  async storePhotoOverview(donationId: string, overview: DonationOverview) {
    await this.db.putItem({ ...overviewKey(donationId), overview });
  }

  async getPhotoOverview(donationId: string) {
    const item = await this.db.getItem<{ overview: DonationOverview }>(
      overviewKey(donationId), { ConsistentRead: true },
    );
    return item?.overview;
  }

  async createDonation(
    record: DonationRecord,
    eventId: string,
    actorId: string,
  ): Promise<void> {
    const tableName = this.db.getTableName();
    const donationKey = KeyBuilder.donation(record.donationId);
    const eventKey = KeyBuilder.donationEvent(record.donationId, record.createdAt, eventId);

    await this.db.transactWrite([
      {
        Put: {
          TableName: tableName,
          Item: {
            ...donationKey,
            entityType: 'DONATION',
            GSI1PK: `DONOR#${record.donorId}`,
            GSI1SK: `DONATION#${record.createdAt}#${record.donationId}`,
            ...record,
          },
          ConditionExpression: 'attribute_not_exists(PK)',
        },
      },
      {
        Put: {
          TableName: tableName,
          Item: {
            ...eventKey,
            entityType: 'DONATION_EVENT',
            eventId,
            donationId: record.donationId,
            fromStatus: null,
            toStatus: record.status,
            actorId,
            createdAt: record.createdAt,
          },
          ConditionExpression: 'attribute_not_exists(PK)',
        },
      },
    ]);
  }

  async getDonationById(donationId: string, consistentRead = false): Promise<DonationRecord | null> {
    const item = await this.db.getItem<Record<string, unknown>>(KeyBuilder.donation(donationId), { ConsistentRead: consistentRead });
    if (!item) {
      return null;
    }
    return mapDonationRecord(item);
  }

  async listDonationsByDonor(
    donorId: string,
    limit: number,
    exclusiveStartKey?: Record<string, unknown>,
  ): Promise<{ items: DonationRecord[]; lastEvaluatedKey?: Record<string, unknown> }> {
    const result = await this.db.queryItems<Record<string, unknown>>({
      IndexName: DYNAMODB_INDEXES.GSI1.name,
      KeyConditionExpression: 'GSI1PK = :pk AND begins_with(GSI1SK, :skPrefix)',
      ExpressionAttributeValues: {
        ':pk': `DONOR#${donorId}`,
        ':skPrefix': 'DONATION#',
      },
      ScanIndexForward: false,
      Limit: limit,
      ExclusiveStartKey: exclusiveStartKey,
    });

    return {
      items: result.items.map(mapDonationRecord),
      lastEvaluatedKey: result.lastEvaluatedKey,
    };
  }

  async transitionStatus(params: {
    donationId: string;
    expectedStatus: DonationStatus;
    nextStatus: DonationStatus;
    actorId: string;
    eventId: string;
    timestamp: string;
    centerId?: string;
    reason?: string;
  }): Promise<void> {
    const tableName = this.db.getTableName();
    const donationKey = KeyBuilder.donation(params.donationId);
    const eventKey = KeyBuilder.donationEvent(params.donationId, params.timestamp, params.eventId);

    const setParts = ['#status = :nextStatus', 'updatedAt = :now'];
    const exprValues: Record<string, unknown> = {
      ':expectedStatus': params.expectedStatus,
      ':nextStatus': params.nextStatus,
      ':now': params.timestamp,
    };

    if (params.centerId) {
      setParts.push('centerId = :centerId');
      exprValues[':centerId'] = params.centerId;
    }

    await this.db.transactWrite([
      {
        Update: {
          TableName: tableName,
          Key: donationKey,
          UpdateExpression: `SET ${setParts.join(', ')}`,
          ConditionExpression: 'attribute_exists(PK) AND #status = :expectedStatus',
          ExpressionAttributeNames: { '#status': 'status' },
          ExpressionAttributeValues: exprValues,
        },
      },
      {
        Put: {
          TableName: tableName,
          Item: {
            ...eventKey,
            entityType: 'DONATION_EVENT',
            eventId: params.eventId,
            donationId: params.donationId,
            fromStatus: params.expectedStatus,
            toStatus: params.nextStatus,
            actorId: params.actorId,
            ...(params.reason ? { reason: params.reason } : {}),
            createdAt: params.timestamp,
          },
          ConditionExpression: 'attribute_not_exists(PK)',
        },
      },
    ]);
  }

  async executeVerificationTransaction(params: {
    donationId: string;
    expectedStatus: DonationStatus;
    nextStatus: 'ADDED_TO_INVENTORY' | 'REJECTED';
    centerId: string;
    verifiedBy: string;
    timestamp: string;
    eventId: string;
    acceptedItems: DonationItem[];
    rejectedItems: Array<{ itemType: string; quantity: number; reason?: string }>;
    verificationNotes?: string;
    extraTransactItems: TransactItem[];
  }): Promise<void> {
    const tableName = this.db.getTableName();
    const donationKey = KeyBuilder.donation(params.donationId);
    const eventKey = KeyBuilder.donationEvent(params.donationId, params.timestamp, params.eventId);

    const setParts = [
      '#status = :nextStatus',
      'centerId = :centerId',
      'verifiedBy = :verifiedBy',
      'verifiedAt = :now',
      'acceptedItems = :acceptedItems',
      'rejectedItems = :rejectedItems',
      'updatedAt = :now',
    ];
    const exprValues: Record<string, unknown> = {
      ':expectedStatus': params.expectedStatus,
      ':nextStatus': params.nextStatus,
      ':centerId': params.centerId,
      ':verifiedBy': params.verifiedBy,
      ':acceptedItems': params.acceptedItems,
      ':rejectedItems': params.rejectedItems,
      ':now': params.timestamp,
    };

    if (params.verificationNotes !== undefined) {
      setParts.push('verificationNotes = :verificationNotes');
      exprValues[':verificationNotes'] = params.verificationNotes;
    }

    await this.db.transactWrite([
      {
        Update: {
          TableName: tableName,
          Key: donationKey,
          UpdateExpression: `SET ${setParts.join(', ')}`,
          ConditionExpression: 'attribute_exists(PK) AND #status = :expectedStatus',
          ExpressionAttributeNames: { '#status': 'status' },
          ExpressionAttributeValues: exprValues,
        },
      },
      {
        Put: {
          TableName: tableName,
          Item: {
            ...eventKey,
            entityType: 'DONATION_EVENT',
            eventId: params.eventId,
            donationId: params.donationId,
            fromStatus: params.expectedStatus,
            toStatus: params.nextStatus,
            centerId: params.centerId,
            actorId: params.verifiedBy,
            createdAt: params.timestamp,
          },
          ConditionExpression: 'attribute_not_exists(PK)',
        },
      },
      ...params.extraTransactItems,
    ]);
  }
}
