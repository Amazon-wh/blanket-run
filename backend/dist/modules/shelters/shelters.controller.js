"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SheltersController = void 0;
const ApiError_1 = require("../../utils/ApiError");
class SheltersController {
    service;
    constructor(service) {
        this.service = service;
    }
    registerShelter = async (req, res) => {
        if (!req.user) {
            throw ApiError_1.ApiError.unauthorized('Authentication required');
        }
        const input = req.body;
        const shelter = await this.service.registerShelter(req.user, input);
        res.status(201).json({
            success: true,
            data: shelter,
        });
    };
    getShelterById = async (req, res) => {
        if (!req.user) {
            throw ApiError_1.ApiError.unauthorized('Authentication required');
        }
        const { id } = req.params;
        const shelter = await this.service.getShelterById(req.user, id);
        res.status(200).json({
            success: true,
            data: shelter,
        });
    };
    createRequest = async (req, res) => {
        if (!req.user) {
            throw ApiError_1.ApiError.unauthorized('Authentication required');
        }
        const { id } = req.params;
        const input = req.body;
        const created = await this.service.createRequest(req.user, id, input);
        res.status(201).json({
            success: true,
            data: created,
        });
    };
    listOpenRequests = async (req, res) => {
        const query = req.query;
        const result = await this.service.listOpenRequests(query);
        res.status(200).json({
            success: true,
            data: result.items,
            ...(result.nextCursor ? { nextCursor: result.nextCursor } : {}),
        });
    };
    updateRequest = async (req, res) => {
        if (!req.user) {
            throw ApiError_1.ApiError.unauthorized('Authentication required');
        }
        const { id } = req.params;
        const input = req.body;
        const updated = await this.service.updateRequest(req.user, id, input);
        res.status(200).json({
            success: true,
            data: updated,
        });
    };
    cancelRequest = async (req, res) => {
        if (!req.user) {
            throw ApiError_1.ApiError.unauthorized('Authentication required');
        }
        const { id } = req.params;
        const input = (req.body ?? {});
        const cancelled = await this.service.cancelRequest(req.user, id, input);
        res.status(200).json({
            success: true,
            data: cancelled,
        });
    };
}
exports.SheltersController = SheltersController;
//# sourceMappingURL=shelters.controller.js.map