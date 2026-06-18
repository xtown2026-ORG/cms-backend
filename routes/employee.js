import express from 'express';
import {
    getAllEmployees,
    getEmployeeById,
    createEmployee,
    updateEmployee,
    deleteEmployee,
    restoreEmployee,
    loginEmployee,
    bulkUploadEmployees,
    setGlobalPassword
} from '../controllers/employeeController.js';
import { requireAdmin, requireAuth } from '../middleware/auth.js';
import { upload } from '../middleware/upload.js';

const router = express.Router();

// Public/Employee routes
router.post('/login', loginEmployee);

// Unified routes with RBAC
// Public: Allow Kiosk/Search access
router.get('/', getAllEmployees);
router.get('/:id', getEmployeeById);

// Admin only actions
router.patch('/global-password', requireAdmin, setGlobalPassword);
router.post('/', requireAdmin, createEmployee);
router.post('/bulk-upload', requireAdmin, upload.single('file'), bulkUploadEmployees);
router.put('/:id', requireAdmin, updateEmployee);
router.delete('/:id', requireAdmin, deleteEmployee);
router.put('/:id/restore', requireAdmin, restoreEmployee); 

export default router;
