import 'dotenv/config';
import { createOrder } from './services/razorpay.js';
import fs from 'fs';

async function testRazorpay() {
    try {
        const log = (msg) => {
            console.log(msg);
            fs.appendFileSync('debug_output.txt', msg + '\n');
        };

        log("Testing Razorpay Order Create...");

        // Log env vars existence (not values)
        log(`KEY_ID exists: ${!!process.env.RAZORPAY_KEY_ID}`);
        log(`KEY_SECRET exists: ${!!process.env.RAZORPAY_KEY_SECRET}`);

        const amount = 100; // 100 INR
        const order = await createOrder(amount, 'INR', 'test_receipt_001');
        log("Razorpay Order Result: " + JSON.stringify(order, null, 2));

        if (!order.id) {
            log("ERROR: Order ID is missing from response!");
        } else {
            log("SUCCESS: Order ID found: " + order.id);
        }

    } catch (error) {
        fs.appendFileSync('debug_output.txt', "Razorpay Test Failed: " + error.message + '\n' + JSON.stringify(error, null, 2));
        console.error("Razorpay Test Failed:", error);
    }
}

testRazorpay();
