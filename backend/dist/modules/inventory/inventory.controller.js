"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.InventoryController = void 0;
const ApiError_1 = require("../../utils/ApiError");
class InventoryController {
    service;
    constructor(service) {
        this.service = service;
    }
    listCentres = async (req, res) => {
        const query = req.query;
        const result = await this.service.listCentres(query.limit, query.cursor);
        res.status(200).json({
            success: true,
            data: result.items,
            ...(result.nextCursor ? { nextCursor: result.nextCursor } : {}),
        });
    };
    getCentreInventory = async (req, res) => {
        if (!req.user) {
            throw ApiError_1.ApiError.unauthorized('Authentication required');
        }
        const { id } = req.params;
        const result = await this.service.getCentreInventory(req.user, id);
        res.status(200).json({
            success: true,
            data: result,
        });
    };
    addStock = async (req, res) => {
        if (!req.user) {
            throw ApiError_1.ApiError.unauthorized('Authentication required');
        }
        const { id } = req.params;
        const input = req.body;
        const result = await this.service.addStock(req.user, id, input);
        res.status(201).json({
            success: true,
            data: result,
        });
    };
}
exports.InventoryController = InventoryController;
//# sourceMappingURL=inventory.controller.js.map