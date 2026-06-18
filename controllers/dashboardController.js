
import { Order, OrderItem, Unit, Item, OrderDayBill } from '../models/index.js';
import { Op } from 'sequelize';
import net from 'net'; // Added for socket printing logic
import { printBill } from '../services/printer.js'; // Reusing for connection/logic

// 1. Get Unit-Wise Matrix
export const getUnitMatrix = async (req, res) => {
    try {
        const { date, unit_id } = req.query; // 'YYYY-MM-DD'
        const targetDate = date || new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Asia/Kolkata',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit'
        }).format(new Date());

        // Fetch aggregation
        // We want: List of all Items, and for each item, the sum of quantities per unit.
        // Group by Item, Unit.

        // Get all units first
        const units = await Unit.findAll({
            where: {
                is_active: true,
                ...(unit_id ? { id: unit_id } : {})
            }
        });
        const unitMap = {};
        units.forEach(u => unitMap[u.id] = u.name);

        // Fetch bills for that date
        const bills = await OrderDayBill.findAll({
            where: { bill_date: targetDate },
            subQuery: false,
            include: [
                {
                    model: Order, as: 'order',
                    required: true,
                    where: {
                        payment_status: 'PAID',
                        ...(unit_id ? { unit_id } : {})
                    },
                    attributes: ['unit_id']
                },
                {
                    model: OrderItem, as: 'items',
                    required: true,
                    include: [{
                        model: Item, as: 'item',
                        attributes: ['id', 'name_en', 'name_ta']
                    }]
                }
            ]
        });

        // Matrix Calculation
        // Format: { "Tea": { "Unit 1": 10, "Unit 2": 5, "Total": 15 }, "Coffee": ... }
        const matrix = {};

        bills.forEach(bill => {
            if (!bill.order) return;
            const unitName = unitMap[bill.order.unit_id] || `Unknown Unit ${bill.order.unit_id}`;

            bill.items.forEach(orderItem => {
                const itemName = orderItem.item ? orderItem.item.name_en : 'Unknown Item';
                const qty = parseFloat(orderItem.quantity || 0);

                if (!matrix[itemName]) {
                    matrix[itemName] = { Total: 0 };
                    // Initialize all units to 0 for this item
                    units.forEach(u => matrix[itemName][u.name] = 0);
                }

                matrix[itemName][unitName] += qty;
                matrix[itemName].Total += qty;
            });
        });

        res.json({ date: targetDate, units: units.map(u => u.name), matrix });
    } catch (error) {
        console.error('Matrix Error:', error);
        res.status(500).json({ error: error.message });
    }
};

// 2. Print Summary to Each Unit's Printer
export const printUnitSummaries = async (req, res) => {
    try {
        const { date, unit_id } = req.body;
        const targetDate = date || new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Asia/Kolkata',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit'
        }).format(new Date());

        console.log(`[Matrix Print] Starting summary print for ${targetDate}${unit_id ? ' for unit ' + unit_id : ''}`);

        // 1. Aggregation Logic (Similar to above but strictly grouped for printing)
        const units = await Unit.findAll({
            where: {
                is_active: true,
                ...(unit_id ? { id: unit_id } : {})
            }
        });
        const bills = await OrderDayBill.findAll({
            where: { bill_date: targetDate },
            subQuery: false,
            include: [
                {
                    model: Order,
                    as: 'order',
                    required: true,
                    where: {
                        payment_status: 'PAID',
                        ...(unit_id ? { unit_id } : {})
                    },
                    attributes: ['unit_id']
                },
                {
                    model: OrderItem, as: 'items',
                    required: true,
                    include: [{
                        model: Item, as: 'item',
                        attributes: ['id', 'name_en', 'name_ta']
                    }]
                }
            ]
        });

        // 2. Build Data per Unit
        // unitData = { 1: { 'Tea': 10, 'Coffee': 5 }, 2: { ... } }
        const unitData = {};

        // Initialize
        units.forEach(u => unitData[u.id] = {});

        bills.forEach(bill => {
            if (!bill.order) return;
            const unitId = bill.order.unit_id;

            bill.items.forEach(item => {
                const name = item.item ? item.item.name_en : 'Unknown';
                const qty = parseFloat(item.quantity || 0);

                if (!unitData[unitId]) unitData[unitId] = {};
                if (!unitData[unitId][name]) unitData[unitId][name] = 0;

                unitData[unitId][name] += qty;
            });
        });

        // 3. Print Loop
        const results = [];

        for (const unit of units) {
            const data = unitData[unit.id];
            const itemsToPrint = Object.entries(data).map(([name, qty]) => ({ name, qty }));

            if (itemsToPrint.length === 0) {
                results.push({ unit: unit.name, status: 'Skipped (No Orders)' });
                continue;
            }

            // Custom "Summary Print" Logic (using stripped down logic from printer.js)
            try {
                // Here we cheat and use the existing "printBill" structure but pass a "fake" order object
                // so it prints the list. Or better, we call a dedicated lightweight print function.
                // Since I cannot change printer.js easily without risk, I will try to use printBill 
                // but formatting might be weird (it expects prices). 
                // BETTER: Add a helper in printer.js? User said "No change present code".
                // I will add a NEW function to printer.js via `append` if possible, or just copy the net socket logic here.

                // I'll stick to a simple socket implementation here to keep it isolated.
                await printSummaryToSocket(unit, itemsToPrint, targetDate);
                results.push({ unit: unit.name, status: 'Success' });
            } catch (err) {
                console.error(`Failed to print for ${unit.name}:`, err.message);
                results.push({ unit: unit.name, status: 'Failed', error: err.message });
            }
        }

        res.json({ success: true, results });

    } catch (error) {
        console.error('Matrix Print Error:', error);
        res.status(500).json({ error: error.message });
    }
};

// net already imported at top of file

async function printSummaryToSocket(unit, items, date) {
    return new Promise((resolve, reject) => {
        const socket = new net.Socket();
        socket.setTimeout(10000);

        socket.on('connect', () => {
            // ESC/POS Commands
            const ESC = '\x1B';
            const GS = '\x1D';
            const INIT = ESC + '@';
            const CENTER = ESC + 'a' + '\x01';
            const LEFT = ESC + 'a' + '\x00';
            const BOLD_ON = ESC + 'E' + '\x01';
            const BOLD_OFF = ESC + 'E' + '\x00';
            const CUT = GS + 'V' + '\x41' + '\x03';

            socket.write(INIT);
            socket.write(CENTER);
            socket.write(BOLD_ON);
            socket.write('DAILY SUMMARY REPORT\n');
            socket.write(BOLD_OFF);
            socket.write(`Date: ${date}\n`);
            socket.write(`Unit: ${unit.name}\n`);
            socket.write('-'.repeat(32) + '\n');
            socket.write(LEFT);

            items.forEach(i => {
                const line = `${i.name}: ${i.qty}\n`;
                socket.write(line);
            });

            socket.write('-'.repeat(32) + '\n');
            socket.write('\n\n');
            socket.write(CUT);
            socket.end();
            resolve();
        });

        socket.on('error', (err) => { socket.destroy(); reject(err); });
        socket.on('timeout', () => { socket.destroy(); reject(new Error('Timeout')); });

        socket.connect(unit.printer_port, unit.printer_ip);
    });
}
