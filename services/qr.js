import crypto from 'crypto';
import QRCode from 'qrcode';
import { QRToken, OrderDayBill } from '../models/index.js';

export async function generateOrderQR(orderId, billId = null, itemId = null, itemIndex = 0) {
    // If no billId is provided, fallback to the very first bill to avoid mapping issues
    if (!billId) {
        const firstBill = await OrderDayBill.findOne({
            where: { order_id: orderId },
            order: [['bill_date', 'ASC']]
        });
        if (firstBill) {
            billId = firstBill.id;
        }
    }

    // Check for existing token, strictly preferring the specific billId and item markers
    let whereClause = { 
        order_id: orderId,
        bill_id: billId,
        item_id: itemId,
        item_index: itemIndex
    };

    let qrToken = await QRToken.findOne({ where: whereClause });

    if (!qrToken) {
        // Generate new token
        const rawToken = crypto.randomBytes(32).toString('hex');
        qrToken = await QRToken.create({
            order_id: orderId,
            bill_id: billId,
            item_id: itemId,
            item_index: itemIndex,
            token: rawToken
        });
    }

    const rawToken = qrToken.token;

    // Use a URL instead of JSON so QR scanners can open it directly
    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173';
    const qrPayload = `${frontendUrl}/qr-verify/${rawToken}`;

    const qrImage = await QRCode.toDataURL(qrPayload);
    const qrBuffer = await QRCode.toBuffer(qrPayload);

    return {
        token: rawToken,
        qrImage,
        qrBuffer
    };
}
