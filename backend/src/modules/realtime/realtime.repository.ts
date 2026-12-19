import { DynamoRepository, KeyBuilder } from '../../config/dynamodb';
import type {
  ConnectionRecord,
  RealtimeRoom,
  RoomMembershipRecord,
} from './realtime.types';

export class RealtimeRepository {
  private readonly db: DynamoRepository;
  private readonly tableName: string;

  constructor(db = new DynamoRepository()) {
    this.db = db;
    this.tableName = db.getTableName();
  }

  async saveConnectionWithRooms(
    connection: ConnectionRecord,
    memberships: RoomMembershipRecord[],
  ): Promise<void> {
    const connKey = KeyBuilder.connection(connection.connectionId);
    const transactItems = [
      {
        Put: {
          TableName: this.tableName,
          Item: {
            ...connKey,
            entityType: 'WS_CONNECTION',
            ...connection,
          },
        },
      },
      ...memberships.map((membership) => ({
        Put: {
          TableName: this.tableName,
          Item: {
            ...KeyBuilder.roomMembership(membership.room, membership.connectionId),
            entityType: 'WS_ROOM_MEMBERSHIP',
            ...membership,
          },
        },
      })),
    ];

    await this.db.transactWrite(transactItems);
  }

  async getConnection(connectionId: string): Promise<ConnectionRecord | null> {
    const item = await this.db.getItem<ConnectionRecord & Record<string, unknown>>(
      KeyBuilder.connection(connectionId),
    );
    if (!item) return null;
    return {
      connectionId: item.connectionId,
      userId: item.userId,
      role: item.role,
      ...(item.centerId ? { centerId: item.centerId } : {}),
      ...(item.shelterId ? { shelterId: item.shelterId } : {}),
      ...(item.volunteerId ? { volunteerId: item.volunteerId } : {}),
      authorizedRooms: Array.isArray(item.authorizedRooms) ? item.authorizedRooms : [],
      isDispatcher: Boolean(item.isDispatcher),
      connectedAt: item.connectedAt,
      expiresAt: item.expiresAt,
      ttl: item.ttl,
    };
  }

  async addRoomMembership(
    connection: ConnectionRecord,
    membership: RoomMembershipRecord,
  ): Promise<void> {
    const rooms = Array.from(new Set([...connection.authorizedRooms, membership.room]));
    await this.db.transactWrite([
      {
        Put: {
          TableName: this.tableName,
          Item: {
            ...KeyBuilder.roomMembership(membership.room, membership.connectionId),
            entityType: 'WS_ROOM_MEMBERSHIP',
            ...membership,
          },
        },
      },
      {
        Update: {
          TableName: this.tableName,
          Key: KeyBuilder.connection(connection.connectionId),
          UpdateExpression: 'SET authorizedRooms = :rooms',
          ConditionExpression: 'attribute_exists(PK)',
          ExpressionAttributeValues: {
            ':rooms': rooms,
          },
        },
      },
    ]);
  }

  async removeRoomMembership(room: RealtimeRoom, connectionId: string): Promise<void> {
    await this.db.deleteItem(KeyBuilder.roomMembership(room, connectionId));
  }

  async listRoomMemberships(room: RealtimeRoom): Promise<RoomMembershipRecord[]> {
    const memberships: RoomMembershipRecord[] = [];
    let exclusiveStartKey: Record<string, unknown> | undefined;

    do {
      const page = await this.db.queryItems<RoomMembershipRecord & Record<string, unknown>>({
        KeyConditionExpression: 'PK = :pk AND begins_with(SK, :skPrefix)',
        ExpressionAttributeValues: {
          ':pk': `ROOM#${room}`,
          ':skPrefix': 'CONNECTION#',
        },
        ExclusiveStartKey: exclusiveStartKey,
      });

      for (const item of page.items) {
        memberships.push({
          room: item.room,
          connectionId: item.connectionId,
          userId: item.userId,
          role: item.role,
          isDispatcher: Boolean(item.isDispatcher),
          joinedAt: item.joinedAt,
          expiresAt: item.expiresAt,
          ttl: item.ttl,
        });
      }
      exclusiveStartKey = page.lastEvaluatedKey;
    } while (exclusiveStartKey);

    return memberships;
  }

  /**
   * Idempotently removes a connection record and all of its known room memberships.
   * Safe when records are already missing.
   */
  async deleteConnectionAndMemberships(
    connectionId: string,
    extraRooms: RealtimeRoom[] = [],
  ): Promise<void> {
    const existing = await this.getConnection(connectionId);
    const rooms = new Set<RealtimeRoom>([
      ...(existing?.authorizedRooms ?? []),
      ...extraRooms,
    ]);

    const deleteKeys = [
      KeyBuilder.connection(connectionId),
      ...Array.from(rooms).map((room) => KeyBuilder.roomMembership(room, connectionId)),
    ];

    for (const key of deleteKeys) {
      await this.db.deleteItem(key);
    }
  }
}
