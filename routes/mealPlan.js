import express from 'express';
import { generateMealPlan } from '../controllers/mealPlanController.js';
import { requireAuth, authorize } from '../middleware/auth.js';

const router = express.Router();


router.get('/', requireAuth, authorize(['admin', 'employee', 'user']), generateMealPlan);
router.post('/', requireAuth, authorize(['admin', 'employee']), generateMealPlan);

export default router;
