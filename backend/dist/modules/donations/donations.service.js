"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DonationsService = void 0;
const node_crypto_1 = require("node:crypto");
const dynamodb_1 = require("../../config/dynamodb");
const ApiError_1 = require("../../utils/ApiError");
const pagination_1 = require("../../utils/pagination");
const ALLOWED_STATUS_TRANSITIONS = {
    CREATED: ['PICKUP_SCHEDULED', 'DROPPED_OFF'],
    PICKUP_SCHEDULED: ['COLLECTED', 'DROPPED_OFF'],
    COLLECTED: ['VERIFIED', 'REJECTED'],
    DROPPED_OFF: ['VERIFIED', 'REJECTED'],
    VERIFIED: ['REJECTED'],
    REJECTED: [],
    ADDED_TO_INVENTORY: [],
};
const VERIFIABLE_STATUSES = [
    'CREATED',
    'PICKUP_SCHEDULED',
    'COLLECTED',
    'DROPPED_OFF',
];
function aggregateQuantitiesByItemType(items) {
    const totals = new Map();
    for (const item of items) {
        totals.set(item.itemType, (totals.get(item.itemType) ?? 0) + item.quantity);
    }
    return totals;
}
class DonationsService {
    repo;
    inventoryService;
    constructor(repo, inventoryService) {
        this.repo = repo;
        this.inventoryService = inventoryService;
    }
    async createDonation(user, input) {
        if (user.role !== 'DONOR') {
            throw ApiError_1.ApiError.forbidden('Only donors can create donations');
        }
        const now = new Date().toISOString();
        const donationId = (0, node_crypto_1.randomUUID)();
        const eventId = (0, node_crypto_1.randomUUID)();
        const record = {
            donationId,
            donorId: user.userId,
            items: input.items,
            fulfilmentMethod: input.fulfilmentMethod,
            ...(input.pickupLocation ? { pickupLocation: input.pickupLocation } : {}),
            ...(input.photos && input.photos.length > 0 ? { photos: input.photos } : {}),
            ...(input.notes ? { notes: input.notes } : {}),
            status: 'CREATED',
            createdAt: now,
            updatedAt: now,
        };
        try {
            await this.repo.createDonation(record, eventId, user.userId);
        }
        catch (error) {
            if ((0, dynamodb_1.isConditionalCheckFailure)(error)) {
                throw ApiError_1.ApiError.conflict('Donation identifier already exists', 'CONFLICT');
            }
            throw error;
        }
        return record;
    }
    async listMyDonations(user, limit, cursor) {
        if (user.role !== 'DONOR') {
            throw ApiError_1.ApiError.forbidden('Only donors can list their own donations');
        }
        const startKey = (0, pagination_1.decodeCursor)(cursor);
        const result = await this.repo.listDonationsByDonor(user.userId, limit, startKey);
        return {
            items: result.items,
            nextCursor: (0, pagination_1.encodeCursor)(result.lastEvaluatedKey),
        };
    }
    async getDonationById(user, donationId) {
        const donation = await this.repo.getDonationById(donationId);
        if (!donation) {
            throw ApiError_1.ApiError.notFound('Donation not found');
        }
        if (user.role === 'ADMIN') {
            return donation;
        }
        if (user.role === 'DONOR') {
            if (donation.donorId !== user.userId) {
                throw ApiError_1.ApiError.forbidden('You do not have permission to view this donation');
            }
            return donation;
        }
        if (user.role === 'CENTRE_OPERATOR') {
            if (donation.centerId && user.centerId && donation.centerId !== user.centerId) {
                throw ApiError_1.ApiError.forbidden('You do not have permission to view this donation');
            }
            return donation;
        }
        throw ApiError_1.ApiError.forbidden('You do not have permission to view this donation');
    }
    async updateDonationStatus(user, donationId, input) {
        const donation = await this.repo.getDonationById(donationId);
        if (!donation) {
            throw ApiError_1.ApiError.notFound('Donation not found');
        }
        const allowedNext = ALLOWED_STATUS_TRANSITIONS[donation.status];
        if (!allowedNext.includes(input.status)) {
            throw ApiError_1.ApiError.conflict(`Cannot transition donation from ${donation.status} to ${input.status}`, 'STATE_CONFLICT');
        }
        if (user.role === 'DONOR') {
            if (donation.donorId !== user.userId || input.status !== 'DROPPED_OFF') {
                throw ApiError_1.ApiError.forbidden('Donors may only mark their own donation as DROPPED_OFF');
            }
        }
        else if (user.role === 'VOLUNTEER') {
            if (donation.status !== 'PICKUP_SCHEDULED' || input.status !== 'COLLECTED') {
                throw ApiError_1.ApiError.forbidden('Volunteers may only mark PICKUP_SCHEDULED donations as COLLECTED');
            }
        }
        else if (user.role === 'CENTRE_OPERATOR') {
            const targetCenter = input.centerId ?? donation.centerId;
            if (targetCenter) {
                await this.inventoryService.assertCentreAuthorization(user, targetCenter);
            }
        }
        else if (user.role !== 'ADMIN') {
            throw ApiError_1.ApiError.forbidden('You do not have permission to update donation status');
        }
        const now = new Date().toISOString();
        const eventId = (0, node_crypto_1.randomUUID)();
        try {
            await this.repo.transitionStatus({
                donationId,
                expectedStatus: donation.status,
                nextStatus: input.status,
                actorId: user.userId,
                eventId,
                timestamp: now,
                centerId: input.centerId,
                reason: input.reason,
            });
        }
        catch (error) {
            if ((0, dynamodb_1.isConditionalCheckFailure)(error)) {
                throw ApiError_1.ApiError.conflict('Donation status was modified concurrently; please retry', 'STATE_CONFLICT');
            }
            throw error;
        }
        return {
            ...donation,
            status: input.status,
            ...(input.centerId ? { centerId: input.centerId } : {}),
            updatedAt: now,
        };
    }
    async verifyDonation(user, donationId, input) {
        await this.inventoryService.assertCentreAuthorization(user, input.centerId);
        const donation = await this.repo.getDonationById(donationId);
        if (!donation) {
            throw ApiError_1.ApiError.notFound('Donation not found');
        }
        if (!VERIFIABLE_STATUSES.includes(donation.status)) {
            throw ApiError_1.ApiError.conflict(`Donation in status ${donation.status} cannot be verified`, 'STATE_CONFLICT');
        }
        const submittedTotals = aggregateQuantitiesByItemType(donation.items);
        const acceptedTotals = aggregateQuantitiesByItemType(input.acceptedItems);
        const rejectedTotals = aggregateQuantitiesByItemType(input.rejectedItems);
        for (const itemType of acceptedTotals.keys()) {
            if (!submittedTotals.has(itemType)) {
                throw ApiError_1.ApiError.validationError(`Accepted item type ${itemType} was not part of the submitted donation`);
            }
        }
        for (const itemType of rejectedTotals.keys()) {
            if (!submittedTotals.has(itemType)) {
                throw ApiError_1.ApiError.validationError(`Rejected item type ${itemType} was not part of the submitted donation`);
            }
        }
        for (const [itemType, submittedQty] of submittedTotals.entries()) {
            const acceptedQty = acceptedTotals.get(itemType) ?? 0;
            const rejectedQty = rejectedTotals.get(itemType) ?? 0;
            if (acceptedQty + rejectedQty !== submittedQty) {
                throw ApiError_1.ApiError.validationError(`For ${itemType}, accepted (${acceptedQty}) + rejected (${rejectedQty}) must equal submitted (${submittedQty})`);
            }
        }
        const now = new Date().toISOString();
        const eventId = (0, node_crypto_1.randomUUID)();
        const totalAccepted = Array.from(acceptedTotals.values()).reduce((sum, q) => sum + q, 0);
        const nextStatus = totalAccepted > 0 ? 'ADDED_TO_INVENTORY' : 'REJECTED';
        const extraTransactItems = [];
        const movements = [];
        if (totalAccepted > 0) {
            for (const [itemType, quantity] of acceptedTotals.entries()) {
                if (quantity <= 0)
                    continue;
                const prepared = this.inventoryService.prepareStockAdditionItems({
                    centerId: input.centerId,
                    itemType,
                    quantity,
                    movementType: 'DONATION_RECEIVED',
                    sourceType: 'DONATION',
                    sourceId: donationId,
                    actorId: user.userId,
                    reason: input.verificationNotes ?? `Verified donation ${donationId}`,
                    timestamp: now,
                });
                extraTransactItems.push(...prepared.transactItems);
                movements.push(prepared.movement);
            }
        }
        try {
            await this.repo.executeVerificationTransaction({
                donationId,
                expectedStatus: donation.status,
                nextStatus,
                centerId: input.centerId,
                verifiedBy: user.userId,
                timestamp: now,
                eventId,
                acceptedItems: input.acceptedItems,
                rejectedItems: input.rejectedItems,
                verificationNotes: input.verificationNotes,
                extraTransactItems,
            });
        }
        catch (error) {
            if ((0, dynamodb_1.isConditionalCheckFailure)(error)) {
                throw ApiError_1.ApiError.conflict('Donation has already been verified or modified concurrently', 'STATE_CONFLICT');
            }
            throw error;
        }
        const updatedDonation = {
            ...donation,
            status: nextStatus,
            centerId: input.centerId,
            verifiedBy: user.userId,
            verifiedAt: now,
            acceptedItems: input.acceptedItems,
            rejectedItems: input.rejectedItems,
            ...(input.verificationNotes !== undefined
                ? { verificationNotes: input.verificationNotes }
                : {}),
            updatedAt: now,
        };
        return {
            donation: updatedDonation,
            movements,
        };
    }
}
exports.DonationsService = DonationsService;
//# sourceMappingURL=donations.service.js.map