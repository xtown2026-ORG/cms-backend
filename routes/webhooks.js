import express from 'express';
import { handleRazorpayWebhook } from '../controllers/webhookController.js';

const router = express.Router();

// Publicly accessible webhook endpoint from Razorpay
router.post('/razorpay', handleRazorpayWebhook);

export default router;
