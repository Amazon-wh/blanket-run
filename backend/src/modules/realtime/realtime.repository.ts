import { DYNAMODB_INDEXES, DynamoRepository } from '../../config/dynamodb';
import type { AuthenticatedUser } from '../../types/common.types';
import type { RealtimeRoom } from './realtime.types';

export interface ConnectionRecord {
  connectionId: string;
  rooms: RealtimeRoom[];
  connectedAt: string;
  ttl: number;
}

export class RealtimeRepository {
  constructor(private readonly db = new DynamoRepository()) {}

  private connectionKey(connectionId: string) {
    return { PK: `CONNECTION#${connectionId}`, SK: 'META' };
  }

  private roomKey(room: RealtimeRoom, connectionId: string) {
    return { PK: `ROOM#${room}`, SK: `CONNECTION#${connectionId}` };
  }

  async connect(record: ConnectionRecord): Promise<void> {
    const tableName = this.db.getTableName();
    const items = [
      { Put: { TableName: tableName, Item: { ...this.connectionKey(record.connectionId), ...record } } },
      ...record.rooms.map((room) => ({
        Put: { TableName: tableName, Item: { ...this.roomKey(room, record.connectionId), connectionId: record.connectionId, room, ttl: record.ttl } },
      })),
    ];
    await this.db.transactWrite(items);
  }

  async disconnect(connectionId: string): Promise<void> {
    const record = await this.db.getItem<ConnectionRecord & Record<string, unknown>>(this.connectionKey(connectionId));
    if (!record) return;
    const tableName = this.db.getTableName();
    await this.db.transactWrite([
      { Delete: { TableName: tableName, Key: this.connectionKey(connectionId) } },
      ...record.rooms.map((room) => ({ Delete: { TableName: tableName, Key: this.roomKey(room, connectionId) } })),
    ]);
  }

  async connectionIds(room: RealtimeRoom): Promise<string[]> {
    const ids: string[] = [];
    let cursor: Record<string, unknown> | undefined;
    do {
      const page = await this.db.queryItems<Record<string, unknown>>({
        KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
        ExpressionAttributeValues: { ':pk': `ROOM#${room}`, ':prefix': 'CONNECTION#' },
        ...(cursor ? { ExclusiveStartKey: cursor } : {}),
      });
      ids.push(...page.items.map((item) => String(item.connectionId ?? '')).filter(Boolean));
      cursor = page.lastEvaluatedKey;
    } while (cursor);
    return ids;
  }

  async authorizedRooms(user: AuthenticatedUser): Promise<RealtimeRoom[]> {
    if (user.role === 'ADMIN') return ['admins'];
    if (user.role === 'VOLUNTEER') return [`volunteer:${user.userId}`];
    if (user.role !== 'CENTRE_OPERATOR' && user.role !== 'SHELTER_OPERATOR') return [];

    const partition = user.role === 'CENTRE_OPERATOR' ? 'CENTER#ACTIVE' : 'SHELTER#ACTIVE';
    const items: Record<string, unknown>[] = [];
    let cursor: Record<string, unknown> | undefined;
    do {
      const page = await this.db.queryItems<Record<string, unknown>>({
        IndexName: DYNAMODB_INDEXES.GSI1.name,
        KeyConditionExpression: 'GSI1PK = :pk',
        ExpressionAttributeValues: { ':pk': partition },
        ...(cursor ? { ExclusiveStartKey: cursor } : {}),
      });
      items.push(...page.items);
      cursor = page.lastEvaluatedKey;
    } while (cursor);

    if (user.role === 'CENTRE_OPERATOR') {
      return items.flatMap((item) => {
        const centerId = String(item.centerId ?? '');
        const listedOperators = Array.isArray(item.operatorUserIds)
          ? item.operatorUserIds
          : typeof item.operatorUserId === 'string' ? [item.operatorUserId] : [];
        const assigned = user.centerId === centerId || listedOperators.includes(user.userId);
        return assigned && centerId ? [`centre:${centerId}` as const] : [];
      });
    }

    return items.flatMap((item) => {
      const shelterId = String(item.shelterId ?? '');
      return item.operatorUserId === user.userId && shelterId ? [`shelter:${shelterId}` as const] : [];
    });
  }
}
