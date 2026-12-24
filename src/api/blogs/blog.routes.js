import express from 'express';
import { requireAdmin } from '../../middleware/adminAuth.js';
import {
    createBlog,
    getAllBlogs,
    getBlogById,
    getSingleBlog,
    updateBlog,
    deleteBlog,
    trackBlogStats,
    upload,
} from './blog.controller.js';

const router = express.Router();

// Admin routes
router.post('/create', requireAdmin, upload.single('coverImage'), createBlog);
router.put('/update/:id', requireAdmin, upload.single('coverImage'), updateBlog);
router.delete('/delete/:id', requireAdmin, deleteBlog);
router.get('/list', getAllBlogs);
router.get('/slug/:slug', getSingleBlog);
router.post('/track/:slug', trackBlogStats);
router.get('/:id', getBlogById);


export default router;
