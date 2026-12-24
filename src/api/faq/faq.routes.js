// routes/faq.routes.js
import express from 'express';
import { requireAdmin } from '../../middleware/adminAuth.js';
import {
    getAllFAQs,
    createFAQ,
    updateFAQ,
    deleteFAQ,
} from './faq.controller.js';

const router = express.Router();

router.get('/faqs-lists', getAllFAQs);
router.post('/add-faq', requireAdmin, createFAQ);
router.put('/:id', requireAdmin, updateFAQ);
router.delete('/delete/:id', requireAdmin, deleteFAQ);

export default router;
