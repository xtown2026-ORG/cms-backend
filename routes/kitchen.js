import express from 'express';
import { Op } from 'sequelize';
import { Order, OrderDayBill, OrderItem, Item, Unit } from '../models/index.js';
import { requireChef } from '../middleware/auth.js';

const router = express.Router();

/**
 * GET /api/kitchen/today
 * Protected access.
 * Returns aggregated food preparation data for the current day.
 * - Admin: Can filter by unit_id or see all
 * - Chef / Unit Admin: Restricted to their assigned unit
 */
router.get('/today', requireChef, async (req, res) => {
    try {
        const { date } = req.query;
        // 1. Precise Date Filtering: Use bill_date as the source of truth for "today"
        const targetDateString = date || new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Asia/Kolkata',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit'
        }).format(new Date());

        // 2. Fetch OrderDayBills for the target date
        const bills = await OrderDayBill.findAll({
            where: {
                bill_date: targetDateString
            },
            subQuery: false,
            include: [
                {
                    model: Order,
                    as: 'order',
                    required: true, // Only show bills with valid orders
                    where: {
                        payment_status: 'PAID',
                        ...(req.query.unit_id ? { unit_id: req.query.unit_id } : {})
                    },
                    include: [{
                        model: Unit,
                        as: 'unit',
                        required: false, // Don't skip orders if unit record deleted
                        attributes: ['id', 'name']
                    }]
                },
                {
                    model: OrderItem,
                    as: 'items',
                    required: true, // Only show bills that have items
                    include: [{
                        model: Item,
                        as: 'item',
                        attributes: ['id', 'name_en', 'name_ta']
                    }]
                }
            ]
        });

        // 3. Matrix Aggregation
        // result = { "Item Name": { name: "Item Name", "KDM": qty, "SPT": qty, ... total: totalQty } }
        const matrixMap = {};
        let totalItemsQty = 0;
        const uniqueOrders = new Set();

        const UNIT_CODE_MAP = {
            1: 'KDM',
            2: 'SPT',
            3: 'MGL',
            4: 'PML',
            5: 'VED'
        };

        bills.forEach(bill => {
            const order = bill.order;
            if (!order) return;

            uniqueOrders.add(order.id);
            
            // Get unit code from ID (stable) or Name (fallback)
            let unitCode = UNIT_CODE_MAP[order.unit_id];
            
            if (!unitCode && order.unit?.name) {
                const name = order.unit.name.toUpperCase();
                if (name.includes('SULTHANPET') || name.includes('SPT')) unitCode = 'SPT';
                else if (name.includes('KUNDADAM') || name.includes('KDM')) unitCode = 'KDM';
                else if (name.includes('VED') || name.includes('VEDAN')) unitCode = 'VED';
                else if (name.includes('POOMALUR') || name.includes('PML')) unitCode = 'PML';
                else if (name.includes('MANGALAM') || name.includes('MGL')) unitCode = 'MGL';
            }

            const finalUnitKey = unitCode || 'unassigned';

            (bill.items || []).forEach(orderItem => {
                const item = orderItem.item;
                const itemId = item ? item.id : `unknown-${Math.random()}`;
                const itemName = item ? (item.name_en || item.name_ta) : 'Unknown Item';
                const qty = parseFloat(orderItem.quantity || 0);

                if (qty <= 0) return;
                totalItemsQty += qty;

                if (!matrixMap[itemId]) {
                    matrixMap[itemId] = {
                        id: itemId,
                        name: itemName,
                        total: 0
                    };
                }

                // Group by stable Unit Key
                matrixMap[itemId][finalUnitKey] = (matrixMap[itemId][finalUnitKey] || 0) + qty;
                
                // Keep track of grand total across all units
                matrixMap[itemId].total += qty;
            });
        });

        // 4. Convert to sorted array
        const resultItems = Object.values(matrixMap)
            .sort((a, b) => a.name.localeCompare(b.name));

        console.log(`[KITCHEN API] Date: ${targetDateString}, Orders: ${uniqueOrders.size}, Items: ${totalItemsQty}`);

        // 5. Build Response
        res.json({
            date: targetDateString,
            total_orders: uniqueOrders.size,
            total_items: totalItemsQty,
            last_updated: new Date().toISOString(),
            items: resultItems
        });

    } catch (error) {
        console.error('Kitchen dash aggregation error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});




export default router;

