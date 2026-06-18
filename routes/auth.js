import express from 'express';
import { login, logout, getMe, employeeLogin } from '../controllers/authController.js';
import { requireAuth } from '../middleware/auth.js';

const router = express.Router();


//login
router.post('/login', login);

//employee-login
router.post('/employee-login', employeeLogin);

//logout
router.post('/logout', logout);

//me
router.get('/me', requireAuth, getMe);



export default router;
