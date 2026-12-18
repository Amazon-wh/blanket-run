import 'dotenv/config';
import { ScanCommand } from '@aws-sdk/lib-dynamodb';
import { getDynamoDocumentClient, KeyBuilder } from '../config/dynamodb';
import { DispatchRepository, dispatchKeys, isDispatchConflict } from '../modules/dispatch/dispatch.repository';
import type { Delivery } from '../modules/dispatch/dispatch.types';

async function main() {
  const repo = new DispatchRepository();
  const apply = process.env.PHASE3_BACKFILL === 'apply';
  const table = repo.db.getTableName();
  const client = getDynamoDocumentClient();
  console.info(`${apply ? 'Applying' : 'Previewing'} Phase 3 indexes on ${table}`);
  let cursor: Record<string, unknown> | undefined;
  let candidates = 0;
  let conflicts = 0;
  do {
    const page = await client.send(new ScanCommand({
      TableName: table, ExclusiveStartKey: cursor, ConsistentRead: true, Limit: 100,
      FilterExpression: '(entityType = :delivery AND #status IN (:assigned, :pickup, :transit)) OR (entityType = :shelter AND #status = :active)',
      ExpressionAttributeNames: { '#status': 'status' },
      ExpressionAttributeValues: {
        ':delivery': 'DELIVERY', ':shelter': 'SHELTER', ':active': 'ACTIVE',
        ':assigned': 'ASSIGNED', ':pickup': 'PICKUP_PENDING', ':transit': 'IN_TRANSIT',
      },
    }));
    for (const item of page.Items ?? []) {
      try {
        if (item.entityType === 'SHELTER') {
          if (item.GSI1PK === 'SHELTER#ACTIVE') continue;
          candidates += 1;
          if (apply) await repo.db.updateItem(KeyBuilder.shelter(item.shelterId), {
            ConditionExpression: '#status = :active AND updatedAt = :previous',
            UpdateExpression: 'SET GSI1PK = :partition, GSI1SK = :sort',
            ExpressionAttributeNames: { '#status': 'status' },
            ExpressionAttributeValues: {
              ':active': 'ACTIVE', ':previous': item.updatedAt, ':partition': 'SHELTER#ACTIVE', ':sort': `SHELTER#${item.shelterId}`,
            },
          });
        } else {
          const delivery = await repo.entity<Delivery>(KeyBuilder.delivery(item.deliveryId));
          if (!delivery || delivery.updatedAt !== item.updatedAt) { conflicts += 1; continue; }
          const allocation = dispatchKeys.allocation(delivery.requestId, delivery.deliveryId);
          const existing = await repo.get(allocation);
          if (existing && item.GSI1PK === 'DELIVERY#ACTIVE') continue;
          candidates += 1;
          if (apply) await repo.transact([
            repo.delivery(delivery, delivery),
            ...(!existing ? [repo.put(allocation, { deliveryId: delivery.deliveryId })] : []),
          ]);
        }
      } catch (error) {
        if (!isDispatchConflict(error)) throw error;
        conflicts += 1;
      }
    }
    cursor = page.LastEvaluatedKey;
  } while (cursor);
  console.info({ candidates, conflicts, applied: apply });
  if (conflicts) process.exitCode = 1;
}

void main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
