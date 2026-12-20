"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.InventoryService = void 0;
exports.assertInventoryInvariant = assertInventoryInvariant;
const node_crypto_1 = require("node:crypto");
const dynamodb_1 = require("../../config/dynamodb");
const ApiError_1 = require("../../utils/ApiError");
const pagination_1 = require("../../utils/pagination");
const inventory_repository_1 = require("./inventory.repository");
function assertInventoryInvariant(item) {
    const sum = item.available + item.reserved + item.pickedUp + item.delivered;
    if (item.totalReceived !== sum) {
        throw ApiError_1.ApiError.internal(`Inventory invariant violated for ${item.centerId}/${item.itemType}`);
    }
}
class InventoryService {
    repo;
    constructor(repo = new inventory_repository_1.InventoryRepository()) {
        this.repo = repo;
    }
    async assertCentreAuthorization(user, centerId) {
        if (user.role === 'ADMIN') {
            return;
        }
        if (user.role !== 'CENTRE_OPERATOR') {
            throw ApiError_1.ApiError.forbidden('Only centre operators or administrators can access centre inventory');
        }
        if (user.centerId && user.centerId !== centerId) {
            throw ApiError_1.ApiError.forbidden('You are not authorized for this collection centre');
        }
        const centre = await this.repo.getCentreProfile(centerId);
        if (centre) {
            if (centre.status === 'INACTIVE') {
                throw ApiError_1.ApiError.forbidden('Collection centre is inactive');
            }
            if (centre.operatorUserIds &&
                centre.operatorUserIds.length > 0 &&
                !centre.operatorUserIds.includes(user.userId)) {
                throw ApiError_1.ApiError.forbidden('You are not assigned to this collection centre');
            }
        }
    }
    async listCentres(limit, cursor) {
        const startKey = (0, pagination_1.decodeCursor)(cursor);
        const result = await this.repo.listCentres(limit, startKey);
        const items = result.items.map((centre) => ({
            centerId: centre.centerId,
            name: centre.name,
            location: centre.location,
            latitude: centre.latitude,
            longitude: centre.longitude,
            geohash: centre.geohash,
            status: centre.status,
            updatedAt: centre.updatedAt,
        }));
        return {
            items,
            nextCursor: (0, pagination_1.encodeCursor)(result.lastEvaluatedKey),
        };
    }
    async getCentreInventory(user, centerId) {
        await this.assertCentreAuthorization(user, centerId);
        const items = await this.repo.getCentreInventory(centerId);
        for (const item of items) {
            assertInventoryInvariant(item);
        }
        return { centerId, items };
    }
    async getCentreMovements(user, centerId, limit = 50) {
        await this.assertCentreAuthorization(user, centerId);
        return this.repo.getCentreMovements(centerId, limit);
    }
    prepareStockAdditionItems(params) {
        const movementId = (0, node_crypto_1.randomUUID)();
        const transactItems = this.repo.buildStockAdditionTransactItems({
            ...params,
            movementId,
        });
        const movement = {
            movementId,
            centerId: params.centerId,
            itemType: params.itemType,
            quantity: params.quantity,
            movementType: params.movementType,
            sourceId: params.sourceId,
            actorId: params.actorId,
            reason: params.reason,
            createdAt: params.timestamp,
        };
        return { transactItems, movement };
    }
    async addStock(user, centerId, input) {
        await this.assertCentreAuthorization(user, centerId);
        const timestamp = new Date().toISOString();
        const movementId = (0, node_crypto_1.randomUUID)();
        const movementType = input.sourceType === 'DONATION' ? 'DONATION_RECEIVED' : 'ADJUSTMENT';
        try {
            await this.repo.executeStockAdditionTransaction({
                centerId,
                itemType: input.itemType,
                quantity: input.quantity,
                movementId,
                movementType,
                sourceType: input.sourceType,
                sourceId: input.sourceId,
                actorId: user.userId,
                reason: input.reason,
                timestamp,
            });
        }
        catch (error) {
            if ((0, dynamodb_1.isConditionalCheckFailure)(error)) {
                throw ApiError_1.ApiError.conflict(`Stock from ${input.sourceType} ${input.sourceId} (${input.itemType}) has already been recorded`, 'STATE_CONFLICT');
            }
            throw error;
        }
        const inventory = await this.repo.getCentreInventory(centerId);
        for (const item of inventory) {
            assertInventoryInvariant(item);
        }
        return {
            movement: {
                movementId,
                centerId,
                itemType: input.itemType,
                quantity: input.quantity,
                movementType,
                sourceId: input.sourceId,
                actorId: user.userId,
                reason: input.reason,
                createdAt: timestamp,
            },
            inventory,
        };
    }
    prepareTransition(params) {
        const movementId = (0, node_crypto_1.randomUUID)();
        const transactItems = this.repo.buildStockTransitionTransactItems({
            ...params,
            movementId,
        });
        return {
            transactItems,
            movement: {
                movementId,
                centerId: params.centerId,
                itemType: params.itemType,
                quantity: params.quantity,
                movementType: params.movementType,
                sourceId: params.sourceId,
                actorId: params.actorId,
                reason: params.reason,
                createdAt: params.timestamp,
            },
        };
    }
    prepareStockReservationItems(params) {
        return this.prepareTransition({
            centerId: params.centerId,
            itemType: params.itemType,
            quantity: params.quantity,
            fromField: 'available',
            toField: 'reserved',
            movementType: 'RESERVED',
            sourceId: params.reservationId,
            actorId: params.actorId,
            reason: params.reason,
            timestamp: params.timestamp,
        });
    }
    prepareStockReleaseItems(params) {
        return this.prepareTransition({
            centerId: params.centerId,
            itemType: params.itemType,
            quantity: params.quantity,
            fromField: 'reserved',
            toField: 'available',
            movementType: 'RETURNED',
            sourceId: params.reservationId,
            actorId: params.actorId,
            reason: params.reason,
            timestamp: params.timestamp,
        });
    }
    prepareStockPickupItems(params) {
        return this.prepareTransition({
            centerId: params.centerId,
            itemType: params.itemType,
            quantity: params.quantity,
            fromField: 'reserved',
            toField: 'pickedUp',
            movementType: 'PICKED_UP',
            sourceId: params.deliveryId,
            actorId: params.actorId,
            reason: params.reason,
            timestamp: params.timestamp,
        });
    }
    prepareStockDeliveryItems(params) {
        return this.prepareTransition({
            centerId: params.centerId,
            itemType: params.itemType,
            quantity: params.quantity,
            fromField: 'pickedUp',
            toField: 'delivered',
            movementType: 'DELIVERED',
            sourceId: params.deliveryId,
            actorId: params.actorId,
            reason: params.reason,
            timestamp: params.timestamp,
        });
    }
}
exports.InventoryService = InventoryService;
//# sourceMappingURL=inventory.service.js.map