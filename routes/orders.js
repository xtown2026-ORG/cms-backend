import express from 'express';
import {
  getAllOrders,
  createOrder,
  payFree,
  payGuest,
  payUPI,
  createRazorpayOrder,
  verifyRazorpayPayment,
  cancelOrder,
  retryPrint,
  scanQR,
  scanQRPost,
  getOrderQR
} from '../controllers/orderController.js';
import { requireAuth, ensureUnitAccess, checkAuth } from '../middleware/auth.js';

const router = express.Router();

// Public Routes (Scanner)
router.get('/scan/:token', scanQR);
router.post('/scan', checkAuth, scanQRPost);
router.post('/', checkAuth, createOrder);

router.use(requireAuth);

router.get('/', getAllOrders);

router.post('/:id/pay-free', payFree);
router.post('/:id/pay-guest', payGuest);
router.post('/:id/pay-upi', payUPI);

router.post('/:id/create-razorpay-order', createRazorpayOrder);
router.post('/:id/verify-razorpay', verifyRazorpayPayment);
router.post('/:id/verify-payment', verifyRazorpayPayment);

router.post('/:id/cancel', cancelOrder);

// Delete pending order - disabled
router.delete('/:id', (req, res) => {
  return res.status(403).json({ error: 'Deleting orders is disabled. All orders are kept for logs.' });
});

router.post('/:orderId/bills/:billId/print', retryPrint);
router.get('/:id/qr', getOrderQR);

export default router;