"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DonationsController = void 0;
const ApiError_1 = require("../../utils/ApiError");
class DonationsController {
    service;
    constructor(service) {
        this.service = service;
    }
    createDonation = async (req, res) => {
        if (!req.user) {
            throw ApiError_1.ApiError.unauthorized('Authentication required');
        }
        const input = req.body;
        const donation = await this.service.createDonation(req.user, input);
        res.status(201).json({
            success: true,
            data: donation,
        });
    };
    listMyDonations = async (req, res) => {
        if (!req.user) {
            throw ApiError_1.ApiError.unauthorized('Authentication required');
        }
        const query = req.query;
        const result = await this.service.listMyDonations(req.user, query.limit, query.cursor);
        res.status(200).json({
            success: true,
            data: result.items,
            ...(result.nextCursor ? { nextCursor: result.nextCursor } : {}),
        });
    };
    getDonationById = async (req, res) => {
        if (!req.user) {
            throw ApiError_1.ApiError.unauthorized('Authentication required');
        }
        const { id } = req.params;
        const donation = await this.service.getDonationById(req.user, id);
        res.status(200).json({
            success: true,
            data: donation,
        });
    };
    verifyDonation = async (req, res) => {
        if (!req.user) {
            throw ApiError_1.ApiError.unauthorized('Authentication required');
        }
        const { id } = req.params;
        const input = req.body;
        const result = await this.service.verifyDonation(req.user, id, input);
        res.status(200).json({
            success: true,
            data: result,
        });
    };
    updateDonationStatus = async (req, res) => {
        if (!req.user) {
            throw ApiError_1.ApiError.unauthorized('Authentication required');
        }
        const { id } = req.params;
        const input = req.body;
        const donation = await this.service.updateDonationStatus(req.user, id, input);
        res.status(200).json({
            success: true,
            data: donation,
        });
    };
}
exports.DonationsController = DonationsController;
//# sourceMappingURL=donations.controller.js.map