import express from 'express';
import { requireAdmin } from '../../middleware/adminAuth.js';
import {
    getAllVendorsSummary,
    deleteVendor, } from "./vendor.controller.js";

const router = express.Router();

router.get('/vendor-lists', getAllVendorsSummary);
router.delete('/vendor/:vendorName', requireAdmin, deleteVendor);

export default router;
