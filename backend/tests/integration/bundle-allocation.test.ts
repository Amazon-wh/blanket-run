import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { KeyBuilder, type DynamoRepository } from '../../src/config/dynamodb';
import { BundlesRepository } from '../../src/modules/bundles/bundles.repository';
import { BundlesService } from '../../src/modules/bundles/bundles.service';
import { InventoryRepository } from '../../src/modules/inventory/inventory.repository';
import {
  InventoryService,
  assertInventoryInvariant,
} from '../../src/modules/inventory/inventory.service';
import type { ItemType } from '../../src/types/common.types';
import { InMemoryDynamoRepository } from '../helpers/inMemoryDynamo';

/**
 * Contract tests validating the assumed Phase 2 bundledQuantity rules
 * (bundled vs unbundled reservations, cancellation, pickup QR verification,
 * and concurrent allocation safety) using DynamoDB TransactWrite semantics.
 */
describe('Assumed Phase 2 Bundled Inventory Contract Tests', () => {
  let db: InMemoryDynamoRepository;
  let repo: DynamoRepository;
  let bundlesRepo: BundlesRepository;
  let inventoryRepo: InventoryRepository;
  let inventoryService: InventoryService;
  let bundlesService: BundlesService;

  const adminUser = {
    userId: 'admin-1',
    role: 'ADMIN' as const,
    groups: ['ADMIN'],
    tokenUse: 'id' as const,
  };

  beforeEach(() => {
    db = new InMemoryDynamoRepository();
    repo = db as unknown as DynamoRepository;
    bundlesRepo = new BundlesRepository(repo);
    inventoryRepo = new InventoryRepository(repo);
    inventoryService = new InventoryService(inventoryRepo);
    bundlesService = new BundlesService(bundlesRepo, inventoryService);
  });

  function seedCentreStock(centerId: string, itemType: ItemType, available: number) {
    db.seedItem({
      PK: `CENTER#${centerId}`,
      SK: 'PROFILE',
      GSI1PK: 'CENTER#ACTIVE',
      GSI1SK: `CENTER#${centerId}`,
      entityType: 'CENTER',
      centerId,
      name: `Centre ${centerId}`,
      status: 'ACTIVE',
      updatedAt: '2026-12-18T00:00:00.000Z',
    });
    db.seedItem({
      PK: `CENTER#${centerId}`,
      SK: `STOCK#${itemType}`,
      entityType: 'CENTER_STOCK',
      centerId,
      itemType,
      totalReceived: available,
      available,
      bundledQuantity: 0,
      reserved: 0,
      pickedUp: 0,
      delivered: 0,
      updatedAt: '2026-12-18T00:00:00.000Z',
    });
  }

  async function reserveStock(params: {
    reservationId?: string;
    centerId: string;
    itemType: ItemType;
    quantity: number;
    volunteerId?: string;
    bundleId?: string;
  }): Promise<string> {
    const reservationId = params.reservationId ?? randomUUID();
    const now = new Date().toISOString();
    const stock = await inventoryService.getCentreStockItem(params.centerId, params.itemType);
    if (!stock) {
      throw new Error('INSUFFICIENT_INVENTORY');
    }

    if (params.bundleId) {
      const bundle = await bundlesRepo.getBundleById(params.bundleId);
      if (!bundle) throw new Error('BUNDLE_NOT_FOUND');
      if (bundle.centerId !== params.centerId || bundle.itemType !== params.itemType) {
        throw new Error('ALLOCATION_MISMATCH');
      }
      if (bundle.quantity !== params.quantity) {
        throw new Error('PARTIAL_BUNDLE_NOT_SUPPORTED');
      }

      await repo.transactWrite([
        {
          Update: {
            TableName: repo.getTableName(),
            Key: KeyBuilder.centreStock(params.centerId, params.itemType),
            UpdateExpression:
              'SET available = available - :q, bundledQuantity = bundledQuantity - :q, reserved = reserved + :q, updatedAt = :now',
            ConditionExpression: 'available >= :q AND bundledQuantity >= :q',
            ExpressionAttributeValues: { ':q': params.quantity, ':now': now },
          },
        },
        {
          Update: {
            TableName: repo.getTableName(),
            Key: KeyBuilder.bundle(params.bundleId),
            UpdateExpression: 'SET #status = :reserved, updatedAt = :now',
            ConditionExpression: 'attribute_exists(PK) AND #status = :available',
            ExpressionAttributeNames: { '#status': 'status' },
            ExpressionAttributeValues: { ':reserved': 'RESERVED', ':available': 'AVAILABLE' },
          },
        },
        {
          Put: {
            TableName: repo.getTableName(),
            Item: {
              ...KeyBuilder.reservation(reservationId),
              entityType: 'RESERVATION',
              reservationId,
              centerId: params.centerId,
              itemType: params.itemType,
              quantity: params.quantity,
              volunteerId: params.volunteerId ?? 'vol-1',
              bundleId: params.bundleId,
              status: 'ACTIVE',
              createdAt: now,
            },
            ConditionExpression: 'attribute_not_exists(PK)',
          },
        },
      ]);
      return reservationId;
    }

    const currentBundled = stock.bundledQuantity ?? 0;
    if (stock.available - currentBundled < params.quantity) {
      throw new Error('INSUFFICIENT_UNBUNDLED_INVENTORY');
    }

    await repo.transactWrite([
      {
        Update: {
          TableName: repo.getTableName(),
          Key: KeyBuilder.centreStock(params.centerId, params.itemType),
          UpdateExpression:
            'SET available = available - :q, reserved = reserved + :q, updatedAt = :now',
          ConditionExpression:
            'available >= :minAvailable AND (attribute_not_exists(bundledQuantity) OR bundledQuantity <= :maxBundled)',
          ExpressionAttributeValues: {
            ':q': params.quantity,
            ':now': now,
            ':minAvailable': stock.available,
            ':maxBundled': stock.available - params.quantity,
          },
        },
      },
      {
        Put: {
          TableName: repo.getTableName(),
          Item: {
            ...KeyBuilder.reservation(reservationId),
            entityType: 'RESERVATION',
            reservationId,
            centerId: params.centerId,
            itemType: params.itemType,
            quantity: params.quantity,
            volunteerId: params.volunteerId ?? 'vol-1',
            status: 'ACTIVE',
            createdAt: now,
          },
          ConditionExpression: 'attribute_not_exists(PK)',
        },
      },
    ]);
    return reservationId;
  }

  async function cancelReservation(reservationId: string): Promise<void> {
    const reservation = await repo.getItem<Record<string, unknown>>(
      KeyBuilder.reservation(reservationId),
    );
    if (!reservation) throw new Error('RESERVATION_NOT_FOUND');

    const now = new Date().toISOString();
    const centerId = String(reservation.centerId);
    const itemType = reservation.itemType as ItemType;
    const qty = Number(reservation.quantity);
    const bundleId = typeof reservation.bundleId === 'string' ? reservation.bundleId : undefined;

    const items = [
      {
        Update: {
          TableName: repo.getTableName(),
          Key: KeyBuilder.reservation(reservationId),
          UpdateExpression: 'SET #status = :cancelled, updatedAt = :now',
          ConditionExpression: 'attribute_exists(PK) AND #status = :active',
          ExpressionAttributeNames: { '#status': 'status' },
          ExpressionAttributeValues: { ':cancelled': 'CANCELLED', ':active': 'ACTIVE', ':now': now },
        },
      },
      bundleId
        ? {
            Update: {
              TableName: repo.getTableName(),
              Key: KeyBuilder.centreStock(centerId, itemType),
              UpdateExpression:
                'SET available = available + :q, bundledQuantity = bundledQuantity + :q, reserved = reserved - :q, updatedAt = :now',
              ConditionExpression: 'reserved >= :q',
              ExpressionAttributeValues: { ':q': qty, ':now': now },
            },
          }
        : {
            Update: {
              TableName: repo.getTableName(),
              Key: KeyBuilder.centreStock(centerId, itemType),
              UpdateExpression:
                'SET available = available + :q, reserved = reserved - :q, updatedAt = :now',
              ConditionExpression: 'reserved >= :q',
              ExpressionAttributeValues: { ':q': qty, ':now': now },
            },
          },
      ...(bundleId
        ? [
            {
              Update: {
                TableName: repo.getTableName(),
                Key: KeyBuilder.bundle(bundleId),
                UpdateExpression: 'SET #status = :available, updatedAt = :now',
                ConditionExpression: 'attribute_exists(PK) AND #status = :reserved',
                ExpressionAttributeNames: { '#status': 'status' },
                ExpressionAttributeValues: {
                  ':available': 'AVAILABLE',
                  ':reserved': 'RESERVED',
                  ':now': now,
                },
              },
            },
          ]
        : []),
    ];

    await repo.transactWrite(items);
  }

  async function pickupReservation(reservationId: string, qrTokenId?: string): Promise<void> {
    const reservation = await repo.getItem<Record<string, unknown>>(
      KeyBuilder.reservation(reservationId),
    );
    if (!reservation) throw new Error('RESERVATION_NOT_FOUND');

    const now = new Date().toISOString();
    const centerId = String(reservation.centerId);
    const itemType = reservation.itemType as ItemType;
    const qty = Number(reservation.quantity);
    const bundleId = typeof reservation.bundleId === 'string' ? reservation.bundleId : undefined;

    if (!bundleId) {
      if (qrTokenId !== undefined) {
        throw new Error('UNBUNDLED_RESERVATION_CANNOT_CONSUME_BUNDLE');
      }
      await repo.transactWrite([
        {
          Update: {
            TableName: repo.getTableName(),
            Key: KeyBuilder.reservation(reservationId),
            UpdateExpression: 'SET #status = :pickedUp, updatedAt = :now',
            ConditionExpression: 'attribute_exists(PK) AND #status = :active',
            ExpressionAttributeNames: { '#status': 'status' },
            ExpressionAttributeValues: {
              ':pickedUp': 'PICKED_UP',
              ':active': 'ACTIVE',
              ':now': now,
            },
          },
        },
        {
          Update: {
            TableName: repo.getTableName(),
            Key: KeyBuilder.centreStock(centerId, itemType),
            UpdateExpression:
              'SET reserved = reserved - :q, pickedUp = pickedUp + :q, updatedAt = :now',
            ConditionExpression: 'reserved >= :q',
            ExpressionAttributeValues: { ':q': qty, ':now': now },
          },
        },
      ]);
      return;
    }

    if (!qrTokenId) {
      throw new Error('INVALID_QR_TOKEN');
    }
    const bundleFromQr = await bundlesRepo.getBundleByQrToken(qrTokenId);
    if (!bundleFromQr) {
      throw new Error('INVALID_QR_TOKEN');
    }
    if (bundleFromQr.bundleId !== bundleId) {
      throw new Error('QR_BUNDLE_MISMATCH');
    }

    await repo.transactWrite([
      {
        Update: {
          TableName: repo.getTableName(),
          Key: KeyBuilder.reservation(reservationId),
          UpdateExpression: 'SET #status = :pickedUp, updatedAt = :now',
          ConditionExpression: 'attribute_exists(PK) AND #status = :active',
          ExpressionAttributeNames: { '#status': 'status' },
          ExpressionAttributeValues: { ':pickedUp': 'PICKED_UP', ':active': 'ACTIVE', ':now': now },
        },
      },
      {
        Update: {
          TableName: repo.getTableName(),
          Key: KeyBuilder.centreStock(centerId, itemType),
          UpdateExpression:
            'SET reserved = reserved - :q, pickedUp = pickedUp + :q, updatedAt = :now',
          ConditionExpression: 'reserved >= :q',
          ExpressionAttributeValues: { ':q': qty, ':now': now },
        },
      },
      {
        Update: {
          TableName: repo.getTableName(),
          Key: KeyBuilder.bundle(bundleId),
          UpdateExpression: 'SET #status = :pickedUp, updatedAt = :now',
          ConditionExpression: 'attribute_exists(PK) AND #status = :reserved',
          ExpressionAttributeNames: { '#status': 'status' },
          ExpressionAttributeValues: {
            ':pickedUp': 'PICKED_UP',
            ':reserved': 'RESERVED',
            ':now': now,
          },
        },
      },
    ]);
  }

  it('prevents concurrent bundled reservations for the same bundle and rejects partial/mismatched allocations', async () => {
    seedCentreStock('C101', 'BLANKET', 30);
    seedCentreStock('C101', 'JACKET', 30);
    seedCentreStock('C102', 'BLANKET', 30);

    const bundle = await bundlesService.createBundle(adminUser, {
      centerId: 'C101',
      itemType: 'BLANKET',
      quantity: 20,
    });

    // Partial bundle reservation rejected
    await expect(
      reserveStock({
        centerId: 'C101',
        itemType: 'BLANKET',
        quantity: 10,
        bundleId: bundle.bundleId,
      }),
    ).rejects.toThrow('PARTIAL_BUNDLE_NOT_SUPPORTED');

    // Cross-centre and cross-itemType bundle reservations rejected
    await expect(
      reserveStock({
        centerId: 'C102',
        itemType: 'BLANKET',
        quantity: 20,
        bundleId: bundle.bundleId,
      }),
    ).rejects.toThrow('ALLOCATION_MISMATCH');
    await expect(
      reserveStock({
        centerId: 'C101',
        itemType: 'JACKET',
        quantity: 20,
        bundleId: bundle.bundleId,
      }),
    ).rejects.toThrow('ALLOCATION_MISMATCH');

    // Two concurrent reservations racing for the same AVAILABLE bundle
    const results = await Promise.allSettled([
      reserveStock({
        centerId: 'C101',
        itemType: 'BLANKET',
        quantity: 20,
        volunteerId: 'vol-1',
        bundleId: bundle.bundleId,
      }),
      reserveStock({
        centerId: 'C101',
        itemType: 'BLANKET',
        quantity: 20,
        volunteerId: 'vol-2',
        bundleId: bundle.bundleId,
      }),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    const stock = await inventoryService.getCentreStockItem('C101', 'BLANKET');
    expect(stock).toMatchObject({
      totalReceived: 30,
      available: 10,
      bundledQuantity: 0,
      reserved: 20,
      pickedUp: 0,
      delivered: 0,
    });
    assertInventoryInvariant(stock!);
    expect((await bundlesRepo.getBundleById(bundle.bundleId))?.status).toBe('RESERVED');
  });

  it('prevents concurrent unbundled reservation from stealing bundled stock and preserves invariants', async () => {
    seedCentreStock('C101', 'BLANKET', 25);

    const bundle = await bundlesService.createBundle(adminUser, {
      centerId: 'C101',
      itemType: 'BLANKET',
      quantity: 15,
    });

    // Only 10 unbundled units remain; reserving 15 unbundled fails
    await expect(
      reserveStock({ centerId: 'C101', itemType: 'BLANKET', quantity: 15 }),
    ).rejects.toThrow('INSUFFICIENT_UNBUNDLED_INVENTORY');

    // Concurrent race: unbundled reservation of 10 vs a new bundle of 10 (only 10 unbundled left)
    const [resOutcome, bundleOutcome] = await Promise.allSettled([
      reserveStock({ centerId: 'C101', itemType: 'BLANKET', quantity: 10 }),
      bundlesService.createBundle(adminUser, {
        centerId: 'C101',
        itemType: 'BLANKET',
        quantity: 10,
      }),
    ]);

    const successCount = [resOutcome, bundleOutcome].filter((r) => r.status === 'fulfilled').length;
    expect(successCount).toBe(1);

    const stock = await inventoryService.getCentreStockItem('C101', 'BLANKET');
    assertInventoryInvariant(stock!);
    expect(stock!.bundledQuantity).toBeLessThanOrEqual(stock!.available);
    expect((await bundlesRepo.getBundleById(bundle.bundleId))?.status).toBe('AVAILABLE');
  });

  it('handles bundled and unbundled cancellations atomically without corrupting bundledQuantity', async () => {
    seedCentreStock('C101', 'BLANKET', 30);

    const bundle = await bundlesService.createBundle(adminUser, {
      centerId: 'C101',
      itemType: 'BLANKET',
      quantity: 20,
    });

    const bundledResId = await reserveStock({
      centerId: 'C101',
      itemType: 'BLANKET',
      quantity: 20,
      bundleId: bundle.bundleId,
    });
    const unbundledResId = await reserveStock({
      centerId: 'C101',
      itemType: 'BLANKET',
      quantity: 5,
    });

    let stock = await inventoryService.getCentreStockItem('C101', 'BLANKET');
    expect(stock).toMatchObject({ available: 5, bundledQuantity: 0, reserved: 25 });

    // Cancel unbundled reservation -> available rises, bundledQuantity stays 0
    await cancelReservation(unbundledResId);
    stock = await inventoryService.getCentreStockItem('C101', 'BLANKET');
    expect(stock).toMatchObject({ available: 10, bundledQuantity: 0, reserved: 20 });
    assertInventoryInvariant(stock!);

    // Cancel bundled reservation -> available and bundledQuantity both restore, bundle becomes AVAILABLE
    await cancelReservation(bundledResId);
    stock = await inventoryService.getCentreStockItem('C101', 'BLANKET');
    expect(stock).toMatchObject({ available: 30, bundledQuantity: 20, reserved: 0 });
    assertInventoryInvariant(stock!);
    expect((await bundlesRepo.getBundleById(bundle.bundleId))?.status).toBe('AVAILABLE');
  });

  it('enforces QR token validation on bundled pickup and blocks unbundled reservations from consuming bundles', async () => {
    seedCentreStock('C101', 'BLANKET', 30);

    const bundle1 = await bundlesService.createBundle(adminUser, {
      centerId: 'C101',
      itemType: 'BLANKET',
      quantity: 12,
    });
    const bundle2 = await bundlesService.createBundle(adminUser, {
      centerId: 'C101',
      itemType: 'BLANKET',
      quantity: 8,
    });

    const bundledResId = await reserveStock({
      centerId: 'C101',
      itemType: 'BLANKET',
      quantity: 12,
      bundleId: bundle1.bundleId,
    });
    const unbundledResId = await reserveStock({
      centerId: 'C101',
      itemType: 'BLANKET',
      quantity: 5,
    });

    // Invalid QR token and wrong bundle QR token rejected
    await expect(pickupReservation(bundledResId, 'brq_nonexistent')).rejects.toThrow(
      'INVALID_QR_TOKEN',
    );
    await expect(pickupReservation(bundledResId, bundle2.qrTokenId)).rejects.toThrow(
      'QR_BUNDLE_MISMATCH',
    );

    // Unbundled reservation cannot consume any bundle QR token
    await expect(pickupReservation(unbundledResId, bundle2.qrTokenId)).rejects.toThrow(
      'UNBUNDLED_RESERVATION_CANNOT_CONSUME_BUNDLE',
    );

    // Valid bundled QR pickup succeeds once and rejects duplicate scan
    await pickupReservation(bundledResId, bundle1.qrTokenId);
    await expect(pickupReservation(bundledResId, bundle1.qrTokenId)).rejects.toThrow();

    // Valid unbundled pickup succeeds without touching bundledQuantity
    await pickupReservation(unbundledResId);

    const stock = await inventoryService.getCentreStockItem('C101', 'BLANKET');
    expect(stock).toMatchObject({
      totalReceived: 30,
      available: 13,
      bundledQuantity: 8,
      reserved: 0,
      pickedUp: 17,
      delivered: 0,
    });
    assertInventoryInvariant(stock!);
    expect((await bundlesRepo.getBundleById(bundle1.bundleId))?.status).toBe('PICKED_UP');
    expect((await bundlesRepo.getBundleById(bundle2.bundleId))?.status).toBe('AVAILABLE');
  });
});
