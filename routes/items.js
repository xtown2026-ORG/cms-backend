import express from 'express';
import {
  getItems,
  getItemById,
  createItem,
  updateItem,
  deleteItem,
  getItemFilters,
  bulkUploadItems
} from '../controllers/itemController.js';
import { requireAuth, authorize, ensureUnitAccess, requireAdmin, checkAuth } from '../middleware/auth.js';
import { upload } from '../middleware/upload.js';

const router = express.Router();

// Public/Common routes (Protected by Auth)
router.get('/', checkAuth, getItems);
router.get('/meta/filters', checkAuth, getItemFilters);
router.get('/:id', checkAuth, getItemById);

// Bulk Upload (Admin Only for now, could be expanded)
router.post('/bulk-upload', requireAdmin, upload.single('file'), bulkUploadItems);
router.post('/products/bulk-upload', requireAdmin, upload.single('file'), bulkUploadItems);

// Management Routes (Admin & Unit Admin)
router.post('/', requireAuth, authorize(['admin', 'unit_admin']), upload.single('image'), createItem);
router.put('/:id', requireAuth, authorize(['admin', 'unit_admin']), upload.single('image'), updateItem);
router.delete('/:id', requireAuth, authorize(['admin', 'unit_admin']), deleteItem);

export default router;

