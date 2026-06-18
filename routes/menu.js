import express from 'express';
import {
    createMenuPlan,
    getTodayMenu,
    getMonthlyMenu,
    deleteMenuPlan,
    updateMenuPlan
} from '../controllers/menuController.js';
import { requireAuth, authorize, requireAdmin } from '../middleware/auth.js';

const router = express.Router();

// Public / User Routes
router.get('/today', getTodayMenu);

// Admin & Employee Management Routes
router.post('/plan', requireAuth, authorize(['admin', 'employee', 'unit_admin']), createMenuPlan);
router.get('/month', requireAuth, authorize(['admin', 'employee', 'unit_admin']), getMonthlyMenu);
router.put('/plan/:id', requireAuth, authorize(['admin', 'employee', 'unit_admin']), updateMenuPlan);
router.delete('/plan/:id', requireAuth, authorize(['admin', 'employee', 'unit_admin']), deleteMenuPlan);

export default router;
