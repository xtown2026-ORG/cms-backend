import 'dotenv/config';
import { Order, User, Unit } from './models/index.js';
import { getOrderQR } from './controllers/orderController.js';
import { sequelize } from './models/index.js';
import { Op } from 'sequelize';

const res = {
    json: (data) => {
        console.log('SUCCESS: getOrderQR returned JSON');
        console.log('Keys:', Object.keys(data));
        console.log('Token:', data.token);
        if (data.qrBuffer) console.log('qrBuffer Type:', data.qrBuffer.type, 'Length:', data.qrBuffer.data.length);
    },
    status: (code) => {
        console.log('RESPONSE STATUS:', code);
        return res;
    }
};

async function run() {
    try {
        let order = await Order.findByPk(72);
        if (!order) {
            console.log('Order 72 not found, finding any PAID order...');
            order = await Order.findOne({ where: { payment_status: 'PAID' } });
        }

        if (!order) { console.log('No PAID orders found.'); return; }

        console.log('Testing with Order:', order.id, 'EmpID:', order.employee_id, 'UserID:', order.user_id, 'Status:', order.payment_status);

        // Mock Req
        const req = {
            params: { id: order.id },
            userRole: order.employee_id ? 'employee' : 'admin',
            userId: order.employee_id || 1,
            userUnitId: order.unit_id
        };

        console.log(`Calling getOrderQR as ${req.userRole} (${req.userId})...`);
        await getOrderQR(req, res);

    } catch (e) {
        console.error('ERROR:', e);
    } finally {
        await sequelize.close();
    }
}
run();
