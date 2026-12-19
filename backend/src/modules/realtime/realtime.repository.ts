import { DynamoRepository } from '../../config/dynamodb';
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
        Put: { TableName: tableName, Item: { ...this.roomKey(room, record.connectionId), connectionId: record.connectionId, room } },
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
    const { items } = await this.db.queryItems<Record<string, unknown>>({
      KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
      ExpressionAttributeValues: { ':pk': `ROOM#${room}`, ':prefix': 'CONNECTION#' },
    });
    return items.map((item) => String(item.connectionId ?? '')).filter(Boolean);
  }
}
