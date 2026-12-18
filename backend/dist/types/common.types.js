"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.VEHICLE_TYPES = exports.VOLUNTEER_AVAILABILITY = exports.REQUEST_STATUSES = exports.REQUEST_URGENCIES = exports.STOCK_MOVEMENT_TYPES = exports.DONATION_STATUSES = exports.FULFILMENT_METHODS = exports.ITEM_CONDITIONS = exports.ITEM_TYPES = exports.USER_ROLES = void 0;
exports.USER_ROLES = [
    'DONOR',
    'CENTRE_OPERATOR',
    'SHELTER_OPERATOR',
    'VOLUNTEER',
    'ADMIN',
];
exports.ITEM_TYPES = ['BLANKET', 'JACKET'];
exports.ITEM_CONDITIONS = ['NEW', 'GOOD', 'FAIR'];
exports.FULFILMENT_METHODS = ['PICKUP', 'DROP_OFF'];
exports.DONATION_STATUSES = [
    'CREATED',
    'PICKUP_SCHEDULED',
    'COLLECTED',
    'DROPPED_OFF',
    'VERIFIED',
    'REJECTED',
    'ADDED_TO_INVENTORY',
];
exports.STOCK_MOVEMENT_TYPES = [
    'DONATION_RECEIVED',
    'RESERVED',
    'PICKED_UP',
    'DELIVERED',
    'ADJUSTMENT',
    'RETURNED',
];
exports.REQUEST_URGENCIES = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'];
exports.REQUEST_STATUSES = [
    'OPEN',
    'PARTIALLY_ALLOCATED',
    'FULLY_ALLOCATED',
    'IN_PROGRESS',
    'FULFILLED',
    'CANCELLED',
    'ON_HOLD',
];
exports.VOLUNTEER_AVAILABILITY = ['AVAILABLE', 'OFFLINE'];
exports.VEHICLE_TYPES = ['FOOT', 'BICYCLE', 'MOTORCYCLE', 'CAR', 'VAN', 'TRUCK'];
//# sourceMappingURL=common.types.js.map