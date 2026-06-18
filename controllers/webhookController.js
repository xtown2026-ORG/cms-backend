import { Order, OrderDayBill, OrderItem, Item, Unit, sequelize } from '../models/index.js';
import { validateWebhookSignature } from '../services/razorpay.js';
import { generateOrderQR } from '../services/qr.js';
import { printOrderBills } from './orderController.js';

/**
 * Handle incoming Razorpay Webhooks
 * Specifically focuses on payment.captured to ensure orders transition to PAID
 * even if the client-side verification is interrupted.
 */
export const handleRazorpayWebhook = async (req, res) => {
    const signature = req.headers['x-razorpay-signature'];
    const body = req.body;

    console.log('[WEBHOOK] Incoming notification from Razorpay');

    // 1. Verify Signature
    const isValid = validateWebhookSignature(body, signature);
    if (!isValid) {
        console.error('[WEBHOOK] Authentication failed: signature mismatch');
        return res.status(200).json({ received: true }); // Always 200 for Razorpay
    }

    const { event, payload } = body;
    console.log(`[WEBHOOK] Processing Event: ${event}`);

    // Handle payment capture
    if (event === 'payment.captured' || event === 'order.paid') {
        const paymentEntity = payload.payment ? payload.payment.entity : payload.order.entity;
        const razorpay_order_id = paymentEntity.order_id;
        const razorpay_payment_id = paymentEntity.id;

        const transaction = await sequelize.transaction();
        try {
            // Find the pending order
            const order = await Order.findOne({
                where: {
                    razorpay_order_id,
                    payment_status: 'PENDING'
                },
                include: [
                    {
                        model: OrderDayBill,
                        as: 'dayBills',
                        include: [{
                            model: OrderItem,
                            as: 'items',
                            include: [{ model: Item, as: 'item' }]
                        }]
                    },
                    { model: Unit, as: 'unit' }
                ],
                transaction,
                lock: transaction.LOCK.UPDATE
            });

            if (!order) {
                console.log(`[WEBHOOK] Handled: Order ${razorpay_order_id} is already PAID or not found.`);
                await transaction.rollback();
                return res.status(200).json({ received: true });
            }

            console.log(`[WEBHOOK] Order ${order.id} verified as PAID via Webhook`);

            // Update status
            await order.update({
                payment_status: 'PAID',
                payment_mode: 'UPI',
                razorpay_payment_id
            }, { transaction });

            // Generate QR tokens for all items in the order
            for (const bill of order.dayBills) {
                for (const orderItem of bill.items) {
                    const qty = Number(orderItem.quantity || 1);
                    for (let i = 0; i < qty; i++) {
                        await generateOrderQR(order.id, bill.id, orderItem.item_id, i);
                    }
                }
            }
            console.log(`[WEBHOOK] QR tokens generated successfully for order ${order.id}`);

            await transaction.commit();
            console.log(`[WEBHOOK] Webhook processing completed for order ${order.id}`);

            // Trigger physical printing ONLY for non-employee orders
            if (!order.employee_id) {
                console.log(`[WEBHOOK] Triggering Thermal Print for Order ${order.id}`);
                await printOrderBills(order);
            } else {
                console.log(`[WEBHOOK] PRINT_BLOCKED_EMPLOYEE_ORDER: Skipping physical print for ${order.id}`);
            }

        } catch (error) {
            if (transaction) await transaction.rollback();
            console.error('[WEBHOOK] Critical error during processing:', error);
        }
    }

    return res.status(200).json({ received: true });
};
