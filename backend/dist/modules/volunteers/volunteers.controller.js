"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.VolunteersController = void 0;
const ApiError_1 = require("../../utils/ApiError");
class VolunteersController {
    service;
    constructor(service) {
        this.service = service;
    }
    getMyProfile = async (req, res) => {
        if (!req.user) {
            throw ApiError_1.ApiError.unauthorized('Authentication required');
        }
        const profile = await this.service.getMyProfile(req.user);
        res.status(200).json({
            success: true,
            data: profile,
        });
    };
    getProfileById = async (req, res) => {
        if (!req.user) {
            throw ApiError_1.ApiError.unauthorized('Authentication required');
        }
        const { id } = req.params;
        const profile = await this.service.getVolunteerProfileById(req.user, id);
        res.status(200).json({
            success: true,
            data: profile,
        });
    };
    upsertProfile = async (req, res) => {
        if (!req.user) {
            throw ApiError_1.ApiError.unauthorized('Authentication required');
        }
        const input = req.body;
        const profile = await this.service.upsertProfile(req.user, input);
        res.status(200).json({
            success: true,
            data: profile,
        });
    };
    updateStatus = async (req, res) => {
        if (!req.user) {
            throw ApiError_1.ApiError.unauthorized('Authentication required');
        }
        const input = req.body;
        const profile = await this.service.updateAvailability(req.user, input);
        res.status(200).json({
            success: true,
            data: profile,
        });
    };
}
exports.VolunteersController = VolunteersController;
//# sourceMappingURL=volunteers.controller.js.map