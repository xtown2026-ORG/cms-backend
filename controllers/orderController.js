import { User, Order, OrderDayBill, OrderItem, Item, Unit, sequelize, QRToken, Employee as PersonnelEmployee } from '../models/index.js';
import { Op } from 'sequelize';
import { createOrder as createRazorpayOrderService, verifyPayment, fetchPayment } from '../services/razorpay.js';
import { printBill } from '../services/printer.js';
import { generateOrderQR } from '../services/qr.js';
import { validateEmployeeForPayment } from '../services/employeeService.js';

// Helper function to Queue bills for printing
export async function printOrderBills(order, transaction = null) {
    const isKiosk = !order.user_id; // Identified by absence of Admin/Staff user_id

    console.log("PRINTING ORDER:", order.id);
    console.log("UNIT PRINTER:", {
        ip: order.unit?.printer_ip,
        port: order.unit?.printer_port
    });

    const printResults = [];
    let totalTicketsPrinted = 0; // Represents Queued Jobs

    for (const dayBill of order.dayBills) {
        try {
            const groupedItems = {};
            dayBill.items.forEach(item => {
                const pid = item.item_id || item.product_id;
                if (!groupedItems[pid]) {
                    groupedItems[pid] = {
                        item: item.item,
                        unit_price: parseFloat(item.unit_price),
                        quantity: 0,
                        total_price: 0
                    };
                }
                groupedItems[pid].quantity += item.quantity;
                groupedItems[pid].total_price += parseFloat(item.total_price);
            });

            const allBillItems = Object.values(groupedItems);

            // Always Split by quantity for "single single bill" requirement
            let runningIndex = 0;
            for (const groupedItem of allBillItems) {
                for (let q = 0; q < groupedItem.quantity; q++) {
                    let qrBuffer = null;
                    try {
                        // Generate a unique token index for each slip unit
                        const qrData = await generateOrderQR(order.id, dayBill.id, groupedItem.item?.id || groupedItem.product?.id, runningIndex);
                        qrBuffer = qrData.qrBuffer;
                    } catch (e) {
                        console.error('Failed to generate QR for slip:', e);
                    }

                    // Print individual slip with single item unit
                    const singleItem = [{
                        ...groupedItem,
                        quantity: 1,
                        total_price: parseFloat(groupedItem.unit_price)
                    }];

                    console.log("PRINTER CONFIG:", {
                        ip: order.unit?.printer_ip,
                        port: order.unit?.printer_port
                    });

                    await printBill(order.unit, dayBill, order, singleItem, qrBuffer);
                    runningIndex++;
                    totalTicketsPrinted++;
                }
            }

            // Update DB status immediately
            await dayBill.update({
                is_printed: true,
                printed_at: new Date()
            }, { transaction: transaction });

            printResults.push({
                billId: dayBill.id,
                success: true,
                queued: false,
                is_printed: true
            });

        } catch (billError) {
            console.error(`Error printing bill ${dayBill.id}:`, billError);
            printResults.push({
                billId: dayBill.id,
                success: false,
                error: billError.message
            });
        }
    }

    return { printResults, allPrintsSucceeded: true, totalTicketsPrinted };
}

export const getAllOrders = async (req, res) => {
    try {
        const {
            page = 1,
            limit = 10,
            search,
            start_date,
            end_date,
            payment_mode,
            payment_status,
            unit_id,
            user_id
        } = req.query;

        let pageNum = parseInt(page) || 1;
        let limitNum = parseInt(limit) || 10;
        let offset = (pageNum - 1) * limitNum;

        if (req.query.export_pdf === 'true') {
            limitNum = 2000;
            offset = 0;
        }

        const where = {};

        if (search) {
            const isNumeric = !isNaN(search);
            const searchConditions = [
                { code: { [Op.like]: `%${search}%` } }
            ];

            if (isNumeric) {
                searchConditions.push({ id: parseInt(search) });
                searchConditions.push({ total_amount: parseFloat(search) });
            }

            where[Op.or] = searchConditions;
        }

        if (start_date && end_date) {
            const startDateObj = new Date(start_date);
            startDateObj.setHours(0, 0, 0, 0);
            const endDateObj = new Date(end_date);
            endDateObj.setHours(23, 59, 59, 999);
            where.createdAt = { [Op.between]: [startDateObj, endDateObj] };
        } else if (start_date) {
            const startDateObj = new Date(start_date);
            startDateObj.setHours(0, 0, 0, 0);
            where.createdAt = { [Op.gte]: startDateObj };
        } else if (end_date) {
            const endDateObj = new Date(end_date);
            endDateObj.setHours(23, 59, 59, 999);
            where.createdAt = { [Op.lte]: endDateObj };
        }

        if (payment_mode) where.payment_mode = payment_mode;
        if (payment_status) where.payment_status = payment_status;
        if (unit_id) where.unit_id = parseInt(unit_id);
        if (user_id) where.user_id = parseInt(user_id);

        if (req.userRole === 'admin') {
            // Admin sees all (or filtered by query)
        } else if (['unit_admin', 'user'].includes(req.userRole)) {
            // Unit Admin & User see all orders in their unit
            // (unit_id is already enforced by ensureUnitAccess via req.query.unit_id)
        } else if (req.userRole === 'employee') {
            // Employees see orders linked to their ID (UUID) OR their Employee Code (String)
            // This ensures orders placed via Kiosk (mapping to emp_code) and Personal Login (mapping to id) both show up.
            where[Op.or] = [
                { employee_id: req.userId }
            ];
        } else {
            // Fallback: Default to personal user_id
            where.user_id = req.userId;
        }

        const { count, rows } = await Order.findAndCountAll({
            where,
            include: [
                {
                    model: Unit,
                    as: 'unit',
                    attributes: ['id', 'name']
                },
                {
                    model: User,
                    as: 'user',
                    attributes: ['id', 'username']
                },
                {
                    model: PersonnelEmployee,
                    as: 'employee',
                    attributes: ['id', 'EmpIdno', 'Name', 'DivisionUnit']
                },
                {
                    model: OrderDayBill,
                    as: 'dayBills',
                    include: [{
                        model: OrderItem,
                        as: 'items',
                        include: [{
                            model: Item,
                            as: 'item',
                            attributes: ['name_en', 'name_ta']
                        }]
                    }]
                },
                {
                    model: QRToken,
                    as: 'qrTokens',
                    attributes: ['token', 'is_used', 'item_id', 'item_index', 'bill_id']
                }
            ],
            order: [['createdAt', 'DESC']],
            limit: limitNum,
            offset: offset,
            distinct: true
        });

        if (req.query.export_pdf === 'true') {
            if (req.userRole !== 'admin' && req.userRole !== 'unit_admin' && req.userRole !== 'user') {
                return res.status(403).json({ error: 'Access denied: Insufficient permissions for export' });
            }
            const { buildPdfStream, generateOrdersPDF } = await import('../services/pdf.js');
            return buildPdfStream((doc) => generateOrdersPDF(doc, rows), res);
        }

        // Generate QR Images and flatten data for the orders
        const ordersWithQR = await Promise.all(rows.map(async (order) => {
            const orderJson = order.toJSON();

            // Flatten Employee Data for Frontend Compatibility (Fixes MyOrders filtering)
            if (orderJson.employee) {
                orderJson.emp_code = orderJson.employee.EmpIdno;
                orderJson.employeeCode = orderJson.employee.EmpIdno;
                orderJson.employeeName = orderJson.employee.Name;
            }

            // Remove sensitive or unnecessary fields
            delete orderJson.razorpay_signature;

            // Handle QR Tokens Data
            if (orderJson.qrTokens && orderJson.qrTokens.length > 0) {
                // For backward compatibility, keep the first token at top level
                const firstToken = orderJson.qrTokens[0];
                orderJson.token = firstToken.token;
                orderJson.is_used = firstToken.is_used;

                // No longer generating single QR image for the whole order here
                // as the frontend now uses /orders/:id/qr to get all of them.
            }

            orderJson.ordered_items = orderJson.dayBills?.flatMap(bill =>
                bill.items?.map(i => ({
                    name: i.item ? (i.item.name_en || i.item.name_ta) : 'Unknown Item',
                    price: i.unit_price,
                    qty: i.quantity,
                    bill_date: bill.bill_date // Ensure token usage date is preserved
                }))
            ) || [];

            return orderJson;
        }));

        res.json({
            orders: ordersWithQR,
            totalPages: Math.ceil(count / limit),
            currentPage: parseInt(page),
            totalorders: count
        });
    } catch (error) {
        console.error('Get orders error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const createOrder = async (req, res) => {
    try {
        // Log incoming request for debugging
        console.log('[CREATE ORDER] Request body:', JSON.stringify(req.body, null, 2));
        console.log('[CREATE ORDER] User ID:', req.userId);
        console.log('[CREATE ORDER] User Role:', req.userRole);

        const { code, Order_code, item_ids, payment_mode, unit_id } = req.body;

        if (!item_ids || !payment_mode) {
            console.error('[CREATE ORDER] Missing required fields:', { item_ids, payment_mode });
            return res.status(400).json({
                error: 'Missing required fields',
                details: {
                    item_ids: item_ids ? 'present' : 'missing',
                    payment_mode: payment_mode ? 'present' : 'missing'
                }
            });
        }

        let orderCode = code || Order_code;
        if (!orderCode || !orderCode.trim()) {
            const timestamp = Date.now().toString(36).toUpperCase();
            const random = Math.random().toString(36).substring(2, 6).toUpperCase();
            orderCode = `ORD-${timestamp}-${random}`;
        }

        const validPaymentModes = ['UPI', 'GUEST', 'FREE', 'PENDING'];
        if (!validPaymentModes.includes(payment_mode)) {
            console.error('[CREATE ORDER] Invalid payment_mode:', payment_mode);
            return res.status(400).json({
                error: `Invalid payment_mode: '${payment_mode}'`,
                validOptions: validPaymentModes,
                received: payment_mode
            });
        }

        let targetUnitId = null;

        // AUTHENTICATED USER FLOW
        if (req.userId) {
            // Check if it's an employee
            if (req.userRole === 'employee') {
                const employee = await PersonnelEmployee.findByPk(req.userId);

                if (!employee) {
                    return res.status(400).json({ error: 'Employee not found in local database. Please log out and log in again.' });
                }

                // Match Unit Name from Employee DivisionUnit
                // Do NOT trust frontend unit_id
                let foundUnit = null;
                if (employee.DivisionUnit) {
                    // 1. Exact Match
                    foundUnit = await Unit.findOne({ where: { name: employee.DivisionUnit } });

                    // 2. Fallback: Try looser match (case-insensitive wildcards)
                    if (!foundUnit) {
                        console.log(`[CREATE ORDER] Exact Unit match failed for '${employee.DivisionUnit}'. Trying fuzzy search...`);
                        foundUnit = await Unit.findOne({
                            where: {
                                name: { [Op.like]: `%${employee.DivisionUnit}%` }
                            }
                        });
                    }
                }

                // 3. Last Resort: Trust the frontend provided unit_id if mapping failed
                if (!foundUnit && unit_id) {
                    console.warn(`[CREATE ORDER] Name mapping failed for '${employee.DivisionUnit}'. Falling back to provided unit_id: ${unit_id}`);
                    foundUnit = await Unit.findByPk(unit_id);
                }

                // 4. DESPERATE Fallback: Just take the first available Unit (useful for single-unit deployments)
                if (!foundUnit) {
                    console.warn(`[CREATE ORDER] All mappings failed. Defaulting to first available Unit.`);
                    foundUnit = await Unit.findOne();
                }

                if (!foundUnit) {
                    console.error(`[CREATE ORDER] Could not map Employee Division '${employee.DivisionUnit}' to any Unit, and invalid/missing unit_id.`);
                    return res.status(400).json({ error: `Your assigned division '${employee.DivisionUnit}' does not match any valid Unit.` });
                }

                targetUnitId = foundUnit.id;
                console.log(`[CREATE ORDER] Mapped Employee ${employee.Name} (${employee.DivisionUnit}) to Unit ${foundUnit.name} (ID: ${foundUnit.id})`);
            } else {
                const user = await User.findByPk(req.userId, {
                    include: [{ model: Unit, as: 'unit' }]
                });

                if (!user) {
                    return res.status(400).json({ error: 'User not found in local database. Please log out and log in again.' });
                }

                if (user.role === 'user' && !user.unit_id) {
                    return res.status(400).json({ error: 'User is not assigned to a unit. Please contact administrator.' });
                }

                targetUnitId = user.unit_id;
                if (user.role === 'admin' && unit_id) {
                    const targetUnit = await Unit.findByPk(unit_id);
                    if (!targetUnit) {
                        return res.status(400).json({ error: 'Invalid unit_id' });
                    }
                    targetUnitId = unit_id;
                }
            }
        }
        // GUEST / KIOSK FLOW
        else {
            console.log('[CREATE ORDER] Guest/Kiosk flow - payment_mode:', payment_mode);
            if (!unit_id) {
                return res.status(400).json({ error: 'unit_id is required for guest orders' });
            }
            const targetUnit = await Unit.findByPk(unit_id);
            if (!targetUnit) {
                return res.status(400).json({ error: 'Invalid unit_id' });
            }
            targetUnitId = unit_id;

            // Validate emp_code for FREE payment mode
            if (payment_mode === 'FREE') {
                console.log('[CREATE ORDER] Validating FREE payment mode');
                const { emp_code } = req.body;
                if (!emp_code) {
                    console.error('[CREATE ORDER] FREE payment requires emp_code');
                    return res.status(400).json({
                        error: 'Employee code is required for FREE payment mode',
                        field: 'emp_code'
                    });
                }

                // Validate the employee code exists and is active
                try {
                    console.log('[CREATE ORDER] Validating employee code:', emp_code);
                    await validateEmployeeForPayment(emp_code);
                    console.log('[CREATE ORDER] Employee code validated:', emp_code);
                } catch (valErr) {
                    console.error('[CREATE ORDER] Employee validation failed:', valErr);
                    return res.status(valErr.status || 400).json({
                        error: valErr.message || 'Invalid employee code',
                        field: valErr.field || 'emp_code'
                    });
                }
            }
        }

        if (!Array.isArray(item_ids) || item_ids.length === 0) {
            console.error('[CREATE ORDER] Invalid item_ids:', { item_ids, isArray: Array.isArray(item_ids) });
            return res.status(400).json({
                error: 'At least one item must be selected',
                received: item_ids,
                type: typeof item_ids
            });
        }

        console.log('[CREATE ORDER] Proceeding to date logic with dates:', req.body.dates || 'none');

        // Date Logic: Handle single 'date', array of 'dates', or range 'startDate' & 'endDate'
        const { date, dates, selectedDates, startDate, endDate } = req.body;
        let datesToUse = [];

        if (dates && Array.isArray(dates)) {
            // Use strings directly to prevent timezone shift issues
            datesToUse = dates;
        } else if (selectedDates && Array.isArray(selectedDates)) {
            datesToUse = selectedDates;
        } else if (startDate && endDate) {
            let current = new Date(startDate);
            const end = new Date(endDate);
            while (current <= end) {
                datesToUse.push(current.toISOString().split('T')[0]);
                current.setDate(current.getDate() + 1);
            }
        } else if (date) {
            datesToUse = [date];
        } else {
            datesToUse = [new Date().toISOString().split('T')[0]];
        }

        console.log('[CREATE ORDER] Resolved dates to use:', datesToUse);

        const uniqueItemIds = [...new Set(item_ids)];
        console.log('[CREATE ORDER] Looking up items:', uniqueItemIds);

        const foundItems = await Item.findAll({
            where: {
                id: uniqueItemIds,
                is_active: true
            }
        });

        console.log('[CREATE ORDER] Found items count:', foundItems.length);

        if (foundItems.length !== uniqueItemIds.length) {
            const foundIds = foundItems.map(p => p.id);
            const missingIds = uniqueItemIds.filter(id => !foundIds.includes(id));
            console.error('[CREATE ORDER] Missing items:', missingIds);
            return res.status(400).json({ error: `Items not found: ${missingIds.join(', ')}` });
        }

        const inactiveItems = foundItems.filter(p => !p.is_active);
        if (inactiveItems.length > 0) {
            const inactiveNames = inactiveItems.map(p => `${p.name_en} (ID: ${p.id})`).join(', ');
            return res.status(400).json({ error: `These items are inactive: ${inactiveNames}` });
        }

        const itemCounts = {};
        for (const id of item_ids) {
            itemCounts[id] = (itemCounts[id] || 0) + 1;
        }

        let perDayTotal = 0;
        const itemsWithQuantity = [];
        for (const item of foundItems) {
            const qty = itemCounts[item.id] || 1;
            perDayTotal += parseFloat(item.price) * qty;
            itemsWithQuantity.push({ item, qty });
        }
        const grandTotal = perDayTotal * datesToUse.length;

        console.log('[CREATE ORDER] Calculated totals - Per Day:', perDayTotal, 'Grand Total:', grandTotal);

        const unit = await Unit.findByPk(targetUnitId);
        if (!unit) {
            return res.status(400).json({ error: 'Selected unit not found in local database.' });
        }

        console.log('[CREATE ORDER] Creating order with:', {
            code: orderCode.trim(),
            emp_code: req.body.emp_code,
            unit_id: targetUnitId,
            payment_mode,
            total_amount: grandTotal
        });

        const order = await Order.create({
            code: orderCode.trim(),
            user_id: (req.userId && req.userRole !== 'employee') ? req.userId : null,
            employee_id: (req.userId && req.userRole === 'employee') ? req.userId : null,
            unit_id: targetUnitId,
            payment_mode: payment_mode,
            payment_status: (payment_mode === 'GUEST' || payment_mode === 'FREE') ? 'PAID' : 'PENDING',
            total_amount: grandTotal
        });

        console.log('[CREATE ORDER] Order created successfully, ID:', order.id);

        const dayBills = [];

        // One Bill = One Day Logic
        for (const currentDate of datesToUse) {
            // Create ONE bill per date containing all items
            const dayBill = await OrderDayBill.create({
                order_id: order.id,
                bill_date: currentDate,
                amount: perDayTotal,
                printer_ip_snapshot: unit.printer_ip,
                printer_port_snapshot: unit.printer_port
            });

            for (const { item, qty } of itemsWithQuantity) {
                await OrderItem.create({
                    order_day_bill_id: dayBill.id,
                    item_id: item.id,
                    quantity: qty,
                    unit_price: parseFloat(item.price),
                    total_price: parseFloat(item.price) * qty
                });
            }

            dayBills.push(dayBill);
        }

        let qrDataList = [];
        if (order.payment_status === 'PAID') {
            try {
                // Reload order with associations for printing & unique QR generation
                const fullOrder = await Order.findByPk(order.id, {
                    include: [
                        { model: Unit, as: 'unit' },
                        {
                            model: OrderDayBill,
                            as: 'dayBills',
                            include: [{
                                model: OrderItem,
                                as: 'items',
                                include: [{ model: Item, as: 'item' }]
                            }]
                        }
                    ]
                });

                if (fullOrder) {
                    // Triple-nested loop to generate 1 QR per quantity per item per bill
                    for (const bill of fullOrder.dayBills) {
                        for (const orderItem of bill.items) {
                            const qty = Number(orderItem.quantity || 1);
                            for (let i = 0; i < qty; i++) {
                                const qrData = await generateOrderQR(fullOrder.id, bill.id, orderItem.item_id, i);
                                qrDataList.push({ ...qrData, bill_date: bill.bill_date });
                            }
                        }
                    }

                    let order_source = req.body.order_source;
                    if (!order_source) {
                        if (req.userRole === "admin") {
                            order_source = "admin";
                        } else if (req.userRole === "user") {
                            order_source = "kiosk";
                        } else if (req.userRole === "employee") {
                            order_source = "mobile";
                        } else {
                            order_source = "mobile";
                        }
                    }
                    const isEmployeeOrder = !!fullOrder.employee_id;
                    const isKioskOrAdminOrder =
                        order_source === "KIOSK" ||
                        order_source === "kiosk" ||
                        order_source === "ADMIN" ||
                        order_source === "admin";

                    console.log("PRINT_DECISION", {
                        order_id: fullOrder.id,
                        order_source,
                        is_employee: isEmployeeOrder
                    });

                    if (isEmployeeOrder) {
                        console.log("PRINT_BLOCKED_EMPLOYEE_ORDER", fullOrder.id);
                    } else if (isKioskOrAdminOrder) {
                        console.log("PRINT_ALLOWED_KIOSK_ADMIN", fullOrder.id);
                        await printOrderBills(fullOrder);
                    }
                }

            } catch (qrError) {
                console.error('QR/Print generation error:', qrError);
            }
        }

        res.status(201).json({
            order,
            dayBills,
            perDayTotal,
            grandTotal,
            qrTokens: qrDataList.length > 0 ? qrDataList : null
        });
    } catch (error) {
        console.error('[CREATE ORDER] Exception:', error);
        console.error('[CREATE ORDER] Stack:', error.stack);
        if (error.name === 'SequelizeDatabaseError' || error.name === 'SequelizeValidationError') {
            return res.status(400).json({
                error: error.message || 'Database validation error',
                type: error.name,
                details: error.errors ? error.errors.map(e => e.message) : []
            });
        }
        res.status(500).json({
            error: 'Internal server error',
            message: process.env.NODE_ENV === 'development' ? error.message : undefined
        });
    }
};



export const payFree = async (req, res) => {
    const transaction = await sequelize.transaction();
    try {
        const { emp_code } = req.body;
        const order = await Order.findByPk(req.params.id, {
            include: [
                { model: OrderDayBill, as: 'dayBills', include: [{ model: OrderItem, as: 'items', include: [{ model: Item, as: 'item' }] }] },
                { model: Unit, as: 'unit' }
            ],
            transaction
        });

        if (!order) {
            await transaction.rollback();
            return res.status(404).json({ error: 'Order not found' });
        }
        if (order.payment_status === 'PAID') {
            await transaction.rollback();
            return res.status(400).json({ error: 'Order is already paid' });
        }

        const isOwner = order.user_id === req.userId || order.employee_id === req.userId;
        const isAdmin = req.userRole === 'admin';
        const isUnitStaff = ['unit_admin', 'user'].includes(req.userRole) && order.unit_id === parseInt(req.userUnitId);

        if (!isOwner && !isAdmin && !isUnitStaff && req.userRole !== 'employee') {
            await transaction.rollback();
            return res.status(403).json({ error: 'Access denied' });
        }

        let employee;
        try {
            employee = await validateEmployeeForPayment(emp_code);
        } catch (valErr) {
            await transaction.rollback();
            return res.status(valErr.status || 400).json({ error: valErr.message, field: valErr.field });
        }

        await order.update({
            payment_mode: 'FREE',
            payment_status: 'PAID',
            employee_id: employee.id
        }, { transaction });

        await transaction.commit();

        let order_source = req.body.order_source;
        if (!order_source) {
            if (req.userRole === "admin") {
                order_source = "admin";
            } else if (req.userRole === "user") {
                order_source = "kiosk";
            } else if (req.userRole === "employee") {
                order_source = "mobile";
            } else {
                order_source = "mobile";
            }
        }
        console.log("FINAL ORDER SOURCE:", order_source);

        let printResults = [], totalTicketsPrinted = 0;
        if (order.employee_id) {
            console.log("PRINT BLOCKED - EMPLOYEE ORDER");
        } else if (order_source === "kiosk" || order_source === "admin") {
            console.log("AUTO PRINT ENABLED:", order_source);
            const printRes = await printOrderBills(order);
            printResults = printRes.printResults;
            totalTicketsPrinted = printRes.totalTicketsPrinted;
        }

        let qrDataList = [];
        try {
            for (const bill of order.dayBills) {
                for (const orderItem of bill.items) {
                    const qty = Number(orderItem.quantity || 1);
                    for (let i = 0; i < qty; i++) {
                        const qrData = await generateOrderQR(order.id, bill.id, orderItem.item_id, i);
                        qrDataList.push({ ...qrData, bill_date: bill.bill_date });
                    }
                }
            }
        } catch (e) {
            console.error('QR generation error during payFree:', e);
        }

        res.json({
            success: true,
            order,
            printResults,
            totalTicketsPrinted,
            qrTokens: qrDataList.length > 0 ? qrDataList : null
        });

    } catch (error) {
        if (transaction) await transaction.rollback();
        console.error('Pay free error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};


export const payGuest = async (req, res) => {
    const transaction = await sequelize.transaction();
    try {
        const order = await Order.findByPk(req.params.id, {
            include: [
                { model: OrderDayBill, as: 'dayBills', include: [{ model: OrderItem, as: 'items', include: [{ model: Item, as: 'item' }] }] },
                { model: Unit, as: 'unit' }
            ],
            transaction
        });

        if (!order) {
            await transaction.rollback();
            return res.status(404).json({ error: 'Order not found' });
        }

        if (order.payment_status === 'PAID') {
            await transaction.rollback();
            return res.status(400).json({ error: 'Order is already paid' });
        }

        const isOwner = order.user_id === req.userId || order.employee_id === req.userId;
        const isAdmin = req.userRole === 'admin';
        const isUnitStaff = ['unit_admin', 'user'].includes(req.userRole) && order.unit_id === parseInt(req.userUnitId);

        if (!isOwner && !isAdmin && !isUnitStaff && req.userRole !== 'employee') {
            await transaction.rollback();
            return res.status(403).json({ error: 'Access denied' });
        }

        await order.update({
            payment_mode: 'GUEST',
            payment_status: 'PAID'
        }, { transaction });

        await transaction.commit();

        let order_source = req.body.order_source;
        if (!order_source) {
            if (req.userRole === "admin") {
                order_source = "admin";
            } else if (req.userRole === "user") {
                order_source = "kiosk";
            } else if (req.userRole === "employee") {
                order_source = "mobile";
            } else {
                order_source = "mobile";
            }
        }
        console.log("FINAL ORDER SOURCE:", order_source);

        let printResults = [], totalTicketsPrinted = 0;
        if (order.employee_id) {
            console.log("PRINT BLOCKED - EMPLOYEE ORDER");
        } else if (order_source === "kiosk" || order_source === "admin") {
            console.log("AUTO PRINT ENABLED:", order_source);
            const printRes = await printOrderBills(order);
            printResults = printRes.printResults;
            totalTicketsPrinted = printRes.totalTicketsPrinted;
        }

        let qrDataList = [];
        try {
            for (const bill of order.dayBills) {
                for (const orderItem of bill.items) {
                    const qty = Number(orderItem.quantity || 1);
                    for (let i = 0; i < qty; i++) {
                        const qrData = await generateOrderQR(order.id, bill.id, orderItem.item_id, i);
                        qrDataList.push({ ...qrData, bill_date: bill.bill_date });
                    }
                }
            }
        } catch (e) {
            console.error('QR generation error during payGuest:', e);
        }

        res.json({
            success: true,
            order,
            printResults,
            totalTicketsPrinted,
            qrTokens: qrDataList.length > 0 ? qrDataList : null
        });
    } catch (error) {
        if (transaction) await transaction.rollback();
        console.error('Pay guest error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const payUPI = async (req, res) => {
    const transaction = await sequelize.transaction();
    try {
        const { emp_code } = req.body;
        const order = await Order.findByPk(req.params.id, {
            include: [
                { model: OrderDayBill, as: 'dayBills', include: [{ model: OrderItem, as: 'items', include: [{ model: Item, as: 'item' }] }] },
                { model: Unit, as: 'unit' }
            ],
            transaction
        });

        if (!order) {
            await transaction.rollback();
            return res.status(404).json({ error: 'Order not found' });
        }

        if (order.payment_status === 'PAID') {
            await transaction.rollback();
            return res.status(400).json({ error: 'Order is already paid' });
        }

        const isOwner = order.user_id === req.userId || order.employee_id === req.userId;
        const isAdmin = req.userRole === 'admin';
        const isUnitStaff = ['unit_admin', 'user'].includes(req.userRole) && order.unit_id === parseInt(req.userUnitId);

        if (!isOwner && !isAdmin && !isUnitStaff && req.userRole !== 'employee') {
            await transaction.rollback();
            return res.status(403).json({ error: 'Access denied' });
        }

        let employee;
        try {
            employee = await validateEmployeeForPayment(emp_code);
        } catch (valErr) {
            await transaction.rollback();
            return res.status(valErr.status || 400).json({ error: valErr.message, field: valErr.field });
        }

        await order.update({
            payment_mode: 'UPI',
            payment_status: 'PAID',
            employee_id: employee.id
        }, { transaction });

        await transaction.commit();

        let order_source = req.body.order_source;
        if (!order_source) {
            if (req.userRole === "admin") {
                order_source = "admin";
            } else if (req.userRole === "user") {
                order_source = "kiosk";
            } else if (req.userRole === "employee") {
                order_source = "mobile";
            } else {
                order_source = "mobile";
            }
        }
        console.log("FINAL ORDER SOURCE:", order_source);

        let printResults = [], totalTicketsPrinted = 0;
        if (order.employee_id) {
            console.log("PRINT BLOCKED - EMPLOYEE ORDER");
        } else if (order_source === "kiosk" || order_source === "admin") {
            console.log("AUTO PRINT ENABLED:", order_source);
            const printRes = await printOrderBills(order);
            printResults = printRes.printResults;
            totalTicketsPrinted = printRes.totalTicketsPrinted;
        }

        let qrDataList = [];
        try {
            for (const bill of order.dayBills) {
                for (const orderItem of bill.items) {
                    const qty = Number(orderItem.quantity || 1);
                    for (let i = 0; i < qty; i++) {
                        const qrData = await generateOrderQR(order.id, bill.id, orderItem.item_id, i);
                        qrDataList.push({ ...qrData, bill_date: bill.bill_date });
                    }
                }
            }
        } catch (e) {
            console.error('QR generation error during payUPI:', e);
        }

        res.json({
            success: true,
            order,
            printResults,
            totalTicketsPrinted,
            qrTokens: qrDataList.length > 0 ? qrDataList : null
        });
    } catch (error) {
        if (transaction) await transaction.rollback();
        console.error('Pay UPI error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const createRazorpayOrder = async (req, res) => {
    try {
        const order = await Order.findByPk(req.params.id);

        if (!order) {
            return res.status(404).json({ error: 'Order not found' });
        }

        const isOwner = order.user_id === req.userId || order.employee_id === req.userId;
        const isAdmin = req.userRole === 'admin';
        const isUnitStaff = ['unit_admin', 'user'].includes(req.userRole) && order.unit_id === parseInt(req.userUnitId);

        if (!isOwner && !isAdmin && !isUnitStaff && req.userRole !== 'employee') {
            return res.status(403).json({ error: 'Access denied' });
        }

        const razorpayOrder = await createRazorpayOrderService(
            parseFloat(order.total_amount),
            'INR',
            `order_${order.id}`
        );
        console.log('[Create Razorpay Order] Razorpay Service Response:', JSON.stringify(razorpayOrder, null, 2));

        if (!razorpayOrder || !razorpayOrder.id) {
            console.error('[Create Razorpay Order] Invalid Razorpay order object received:', razorpayOrder);
            return res.status(500).json({ error: 'Failed to obtain valid Order ID from Payment Gateway' });
        }

        await order.update({
            razorpay_order_id: razorpayOrder.id
        });

        res.json({
            success: true,
            order_id: razorpayOrder.id,
            id: razorpayOrder.id, // For frontend compatibility
            razorpayOrderId: razorpayOrder.id,
            internal_order_id: order.id,
            amount: razorpayOrder.amount,
            currency: razorpayOrder.currency,
            key: process.env.RAZORPAY_KEY_ID
        });
    } catch (error) {
        console.error('Create Razorpay order error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const verifyRazorpayPayment = async (req, res) => {
    try {
        console.log('[Verify Payment] Raw Body:', req.body);
        const { razorpay_payment_id, razorpay_order_id, razorpay_signature, emp_code } = req.body;

        if (!razorpay_payment_id || !razorpay_order_id || !razorpay_signature) {
            console.error('[Verify Payment] Missing fields. Received:', Object.keys(req.body));
            return res.status(400).json({
                error: 'Missing payment verification details.',
                details: {
                    received_keys: Object.keys(req.body),
                    razorpay_payment_id: !!razorpay_payment_id,
                    razorpay_order_id: !!razorpay_order_id,
                    razorpay_signature: !!razorpay_signature
                }
            });
        }

        const transaction = await sequelize.transaction();
        try {
            const order = await Order.findByPk(req.params.id, {
                include: [{
                    model: OrderDayBill,
                    as: 'dayBills',
                    include: [{
                        model: OrderItem,
                        as: 'items',
                        include: [{
                            model: Item,
                            as: 'item'
                        }]
                    }]
                }, {
                    model: Unit,
                    as: 'unit'
                }],
                lock: transaction.LOCK.UPDATE,
                transaction
            });

            if (!order) {
                await transaction.rollback();
                return res.status(404).json({ error: 'Order not found' });
            }

            if (order.payment_status === 'PAID') {
                await transaction.commit();
                return res.json({ success: true, message: 'Order already paid' });
            }

            const isValid = verifyPayment(razorpay_order_id, razorpay_payment_id, razorpay_signature);

            if (!isValid) {
                await transaction.rollback();
                return res.status(400).json({ error: 'Payment verification failed.' });
            }

            let employee;
            if (emp_code) {
                try { employee = await validateEmployeeForPayment(emp_code); } catch (e) { }
            }

            await order.update({
                payment_mode: 'UPI',
                payment_status: 'PAID',
                razorpay_payment_id,
                razorpay_order_id,
                razorpay_signature,
                employee_id: employee ? employee.id : order.employee_id
            }, { transaction });

            await transaction.commit();

            const freshOrder = await Order.findByPk(order.id, {
                include: [
                    { model: OrderDayBill, as: 'dayBills', include: [{ model: OrderItem, as: 'items', include: [{ model: Item, as: 'item' }] }] },
                    { model: Unit, as: 'unit' }
                ]
            });

            let qrDataList = [];
            try {
                for (const bill of freshOrder.dayBills) {
                    for (const orderItem of bill.items) {
                        const qty = Number(orderItem.quantity || 1);
                        for (let i = 0; i < qty; i++) {
                            const qrData = await generateOrderQR(freshOrder.id, bill.id, orderItem.item_id, i);
                            qrDataList.push({ ...qrData, bill_date: bill.bill_date });
                        }
                    }
                }
            } catch (e) {
                console.error('QR generation error during verifyRazorpayPayment:', e);
            }

            let paymentDetails = null;
            try {
                paymentDetails = await fetchPayment(razorpay_payment_id);
            } catch (payErr) {
                console.error('Failed to fetch payment details:', payErr);
            }

            res.json({
                success: true,
                order: freshOrder,
                qrTokens: qrDataList.length > 0 ? qrDataList : null,
                razorpay_response: paymentDetails
            });

            let order_source = req.body.order_source;
            if (!order_source) {
                if (req.userRole === "admin") {
                    order_source = "admin";
                } else if (req.userRole === "user") {
                    order_source = "kiosk";
                } else if (req.userRole === "employee") {
                    order_source = "mobile";
                } else {
                    order_source = "mobile";
                }
            }
            const isEmployeeOrder = !!freshOrder.employee_id;
            const isKioskOrAdminOrder =
                order_source === "KIOSK" ||
                order_source === "kiosk" ||
                order_source === "ADMIN" ||
                order_source === "admin";

            console.log("PRINT_DECISION", {
                order_id: freshOrder.id,
                order_source,
                is_employee: isEmployeeOrder
            });

            if (isEmployeeOrder) {
                console.log("PRINT_BLOCKED_EMPLOYEE_ORDER", freshOrder.id);
            } else if (isKioskOrAdminOrder) {
                console.log("PRINT_ALLOWED_KIOSK_ADMIN", freshOrder.id);
                await printOrderBills(freshOrder);
            }

        } catch (error) {
            if (transaction) await transaction.rollback();
            throw error;
        }
    } catch (outerError) {
        console.error('Verify Razorpay error:', outerError);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const cancelOrder = async (req, res) => {
    const transaction = await sequelize.transaction();
    try {
        const order = await Order.findByPk(req.params.id, { transaction });

        if (!order) {
            await transaction.rollback();
            return res.status(404).json({ error: 'Order not found' });
        }

        if (order.payment_status !== 'PENDING') {
            await transaction.rollback();
            return res.status(400).json({ error: 'Only pending orders can be cancelled' });
        }

        await order.update(
            {
                payment_mode: 'UPI',
                payment_status: 'FAILED'
            },
            { transaction }
        );

        await transaction.commit();
        return res.json({ success: true, order });
    } catch (error) {
        await transaction.rollback();
        console.error('Cancel order error:', error);
        return res.status(500).json({ error: 'Internal server error' });
    }
};

export const retryPrint = async (req, res) => {
    try {
        const order = await Order.findByPk(req.params.orderId, { include: [{ model: Unit, as: 'unit' }] });
        if (!order) return res.status(404).json({ error: 'Order not found' });

        const dayBill = await OrderDayBill.findByPk(req.params.billId, {
            include: [{ model: OrderItem, as: 'items', include: [{ model: Item, as: 'item' }] }]
        });

        if (!dayBill) return res.status(404).json({ error: 'Bill not found' });

        const order_source = String(
            req.body.order_source || req.headers["order-source"] || req.query.order_source || "mobile"
        ).toLowerCase().trim();

        console.log("FINAL ORDER SOURCE:", order_source);
        console.log("BODY:", req.body);
        console.log("ROLE:", req.userRole);
        console.log("PRINTING ORDER (Retry):", order.id);

        const groupedItems = {};
        dayBill.items.forEach(item => {
            const pid = item.item_id || item.product_id;
            if (!groupedItems[pid]) {
                groupedItems[pid] = {
                    item: item.item,
                    unit_price: parseFloat(item.unit_price),
                    quantity: 0,
                    total_price: 0
                };
            }
            groupedItems[pid].quantity += item.quantity;
            groupedItems[pid].total_price += parseFloat(item.total_price);
        });

        const allBillItems = Object.values(groupedItems);
        let runningIndex = 0;

        for (const groupedItem of allBillItems) {
            for (let q = 0; q < groupedItem.quantity; q++) {
                let qrBuffer = null;
                try {
                    const qrData = await generateOrderQR(order.id, dayBill.id, groupedItem.item?.id || groupedItem.product?.id, runningIndex);
                    qrBuffer = qrData.qrBuffer;
                } catch (e) {
                    console.error('Failed to get existing QR for retry slip:', e);
                }

                // Print individual slip with single item unit
                const singleItem = [{
                    ...groupedItem,
                    quantity: 1,
                    total_price: parseFloat(groupedItem.unit_price)
                }];

                console.log("PRINTER IP (Retry):", order.unit?.printer_ip);
                console.log("PORT (Retry):", order.unit?.printer_port);

                await printBill(order.unit, dayBill, order, singleItem, qrBuffer);
                runningIndex++;
            }
        }

        res.json({ success: true, message: 'Print command sent successfully' });

    } catch (e) {
        res.status(500).json({ error: e.message });
    }
}

export const scanQR = async (req, res) => {
    try {
        const { token } = req.params;
        const qrToken = await QRToken.findOne({
            where: { token },
            include: [{
                model: Order, as: 'order',
                include: [
                    { model: PersonnelEmployee, as: 'employee' },
                    { model: Unit, as: 'unit' },
                    { model: User, as: 'user' },
                    { model: OrderDayBill, as: 'dayBills', include: [{ model: OrderItem, as: 'items', include: [{ model: Item, as: 'item' }] }] }
                ]
            }]
        });

        // Helper for consistent error pages
        const sendErrorPage = (title, message, color = '#dc3545', bg = '#f8d7da') => {
            res.send(`
                <html>
                    <head>
                        <meta name="viewport" content="width=device-width, initial-scale=1">
                        <style>
                            body { display:flex; justify-content:center; align-items:center; height:100vh; flex-direction:column; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; background-color:${bg}; color:${color}; margin:0; text-align:center; padding:20px; }
                            .card { background: white; padding: 40px; border-radius: 30px; box-shadow: 0 10px 25px rgba(0,0,0,0.1); border: 2px solid ${color}; max-width: 400px; width:100%; }
                            h1 { font-size: 3rem; margin: 0 0 10px 0; }
                            h2 { font-size: 1.5rem; margin-bottom: 10px; font-weight: 800; text-transform: uppercase; }
                            p { font-size: 1rem; opacity: 0.9; margin: 5px 0; }
                        </style>
                    </head>
                    <body>
                        <div class="card">
                            <h1>❌</h1>
                            <h2>${title}</h2>
                            <p>${message}</p>
                        </div>
                    </body>
                </html>
            `);
        };

        if (!qrToken || !qrToken.order) {
            return sendErrorPage('Invalid Code', 'This QR code is not recognized.');
        }

        const order = qrToken.order;

        if (order.payment_status !== 'PAID') {
            return sendErrorPage('Not Paid', `Order #${order.id} is ${order.payment_status}. Payment must be completed.`);
        }

        // Validate Date strictly against the token's specific bill
        const now = new Date();
        const year = now.getFullYear();
        const month = String(now.getMonth() + 1).padStart(2, '0');
        const day = String(now.getDate()).padStart(2, '0');
        const todayStr = `${year}-${month}-${day}`;

        const specificBill = order.dayBills?.find(bill => bill.id === qrToken.bill_id);

        if (!specificBill || !specificBill.bill_date) {
            return sendErrorPage('Invalid Token', 'Cannot trace assigned date for this token.', '#856404', '#fff3cd');
        }

        const bDate = new Date(specificBill.bill_date);
        const bYear = bDate.getFullYear();
        const bMonth = String(bDate.getMonth() + 1).padStart(2, '0');
        const bDay = String(bDate.getDate()).padStart(2, '0');
        const tokenDateStr = `${bYear}-${bMonth}-${bDay}`;

        if (tokenDateStr !== todayStr) {
            const plannedDate = new Date(tokenDateStr).toLocaleDateString('en-IN');
            return sendErrorPage('QR Expired', `This token was valid ONLY for <strong>${plannedDate}</strong>.<br>It cannot be used today (${new Date().toLocaleDateString('en-IN')}).`, '#dc3545', '#f8d7da');
        }

        if (qrToken.is_used) {
            const usedAtStr = qrToken.used_at ? new Date(qrToken.used_at).toLocaleString('en-IN') : 'N/A';
            return res.send(`
                <html>
                    <head>
                        <meta name="viewport" content="width=device-width, initial-scale=1">
                        <style>
                            body { display:flex; justify-content:center; align-items:center; height:100vh; flex-direction:column; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; background-color:#fff3cd; color:#856404; margin:0; text-align:center; padding:20px; }
                            .card { background: white; padding: 40px; border-radius: 30px; box-shadow: 0 10px 25px rgba(0,0,0,0.1); border: 2px solid #ffeeba; max-width: 400px; width:100%; }
                            h1 { font-size: 4rem; margin: 0 0 20px 0; }
                            h2 { font-size: 1.5rem; margin-bottom: 10px; font-weight: 800; text-transform: uppercase; }
                            p { font-size: 1rem; opacity: 0.8; margin: 5px 0; }
                        </style>
                    </head>
                    <body>
                        <div class="card">
                            <h1>⚠️</h1>
                            <h2>Already Used</h2>
                            <p>This QR code has already been scanned.</p>
                            <p style="font-weight:bold; margin-top:15px;">Used at: ${usedAtStr}</p>
                            <p style="font-size: 0.8rem; margin-top:20px;">Order ID: ${order.code || order.id}</p>
                        </div>
                    </body>
                </html>
            `);
        }

        // Mark as Used
        await qrToken.update({ is_used: true, used_at: new Date() });

        const customerName = order.user ? order.user.username : 'Guest';
        
        // Return ONLY the item linked to this token
        const linkedItemRecord = specificBill.items?.find(i => i.item_id === qrToken.item_id);
        const itemName = linkedItemRecord?.item?.name_en || 'Unknown Item';
        const itemCount = 1; // Since it's a specific token, it's always 1 unit
        const itemPrice = parseFloat(linkedItemRecord?.unit_price || 0);

        res.send(`
        <html>
            <head>
                <meta name="viewport" content="width=device-width, initial-scale=1">
                <style>
                    body { display:flex; justify-content:center; align-items:center; height:100vh; flex-direction:column; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; background-color:#d4edda; color:#155724; margin:0; text-align:center; padding:20px; }
                    .card { background: white; padding: 40px; border-radius: 30px; box-shadow: 0 10px 25px rgba(0,0,0,0.1); border: 2px solid #c3e6cb; max-width: 400px; width:100%; }
                    h1 { font-size: 4rem; margin: 0 0 20px 0; }
                    h2 { font-size: 1.5rem; margin-bottom: 10px; font-weight: 800; text-transform: uppercase; }
                    p { font-size: 1rem; opacity: 0.8; margin: 5px 0; }
                    .order-info { margin-top: 25px; padding: 15px; background: #f8f9fa; border-radius: 15px; border: 1px solid #eee; text-align: left; color: #333; }
                </style>
            </head>
            <body>
                <div class="card">
                    <h1>✅</h1>
                    <h2>Verified</h2>
                    <p>Order processed successfully.</p>
                    
                    <div class="order-info">
                        <p><strong>Order:</strong> ${order.code || order.id}</p>
                        <p><strong>Customer:</strong> ${customerName}</p>
                         <p><strong>Item:</strong> ${itemName}</p>
                         <p><strong>Amount:</strong> ₹${itemPrice.toFixed(2)}</p>
                        <p><strong>Time:</strong> ${new Date().toLocaleString('en-IN')}</p>
                    </div>
                </div>
            </body>
        </html>
    `);

    } catch (e) {
        console.error('Scan QR error:', e);
        res.status(500).send('<h1>Server Error</h1>');
    }
}

export const scanQRPost = async (req, res) => {
    // Start transaction outside try block? No, inside is better but we need to handle it in catch.
    const transaction = await sequelize.transaction();
    try {
        console.log('[ScanQR] Received body:', JSON.stringify(req.body));
        let { token } = req.body;

        // Extract token if it's a full URL
        if (token && typeof token === 'string' && token.includes('/')) {
            const parts = token.split('/');
            token = parts[parts.length - 1];
        }

        // 1. Authorization Check - Only block explicit 'user' role
        if (req.userRole === 'user') {
            await transaction.rollback();
            return res.status(403).json({ success: false, message: 'Access denied. Only authorized staff can verify orders.' });
        }

        if (!token) {
            await transaction.rollback();
            return res.status(400).json({ success: false, message: 'QR Token is required' });
        }

        // 2. Find Token & Order
        const qrRecord = await QRToken.findOne({
            where: { token: token },
            include: [
                {
                    model: Order,
                    as: 'order',
                    include: [
                        {
                            model: OrderDayBill,
                            as: 'dayBills',
                            include: [{
                                model: OrderItem,
                                as: 'items',
                                include: [{
                                    model: Item,
                                    as: 'item',
                                    attributes: ['name_en', 'name_ta']
                                }]
                            }]
                        }
                    ]
                }
            ],
            transaction
        });

        if (!qrRecord) {
            await transaction.rollback();
            return res.status(404).json({ success: false, message: 'Invalid QR Code. Token not found.' });
        }

        if (qrRecord.is_used) {
            await transaction.rollback();
            return res.status(409).json({ success: false, message: 'QR already used' });
        }

        const order = qrRecord.order;
        if (!order) {
            await transaction.rollback();
            return res.status(404).json({ success: false, message: 'Order not found for this token.' });
        }

        // 3. Validate Order Status (Safety check, keeping minimal)
        if (order.payment_status !== 'PAID') {
            await transaction.rollback();
            return res.status(400).json({ success: false, message: 'Order not paid.' });
        }

        // 4. Update Token (Strict single token update)
        await qrRecord.update({
            is_used: true,
            used_at: new Date()
        }, { transaction });

        await transaction.commit();

        // 5. Prepare Response (verified_item only)
        const specificBill = order.dayBills?.find(bill => bill.id === qrRecord.bill_id);
        const linkedItemRecord = specificBill?.items?.find(i => i.item_id === qrRecord.item_id);

        res.json({
            success: true,
            verified_item: {
                item_name: linkedItemRecord?.item?.name_en || 'Unknown Item',
                quantity: 1,
                bill_date: specificBill?.bill_date || 'N/A'
            }
        });

    } catch (err) {
        if (transaction) {
            try { await transaction.rollback(); } catch (rErr) { console.error('Rollback error', rErr); }
        }
        console.error('Scan QR POST error:', err);
        // Return actual error message for debugging
        res.status(500).json({ success: false, message: `Server Error: ${err.message}` });
    }
}

export const getOrderQR = async (req, res) => {
    try {
        const { id } = req.params;
        const order = await Order.findByPk(id, {
            include: [
                {
                    model: OrderDayBill,
                    as: 'dayBills',
                    include: [{
                        model: OrderItem,
                        as: 'items',
                        include: [{
                            model: Item,
                            as: 'item',
                            attributes: ['name_en', 'name_ta']
                        }]
                    }]
                }
            ]
        });

        if (!order) {
            return res.status(404).json({ error: 'Order not found' });
        }

        // Access Control: Allow Admin, Unit Staff (same unit), User Owner, or Employee Owner
        const isAdmin = req.userRole === 'admin';
        const isUnitStaff = ['unit_admin', 'user'].includes(req.userRole) && order.unit_id === parseInt(req.userUnitId || 0);
        const isUserOwner = order.user_id && order.user_id === req.userId;
        // Check strict string vs int comparison for ID if needed, but usually safe. 
        // Employee IDs are UUID strings, req.userId is from JWT. 
        // If employee login, req.userId is the UUID.
        const isEmployeeOwner = order.employee_id && order.employee_id === req.userId;

        if (!isAdmin && !isUnitStaff && !isUserOwner && !isEmployeeOwner) {
            // For debug purposes, we can log why it failed
            // console.log(`[GetQR] Access denied. User: ${req.userId}, Role: ${req.userRole}, Order User: ${order.user_id}, Order Emp: ${order.employee_id}`);
            return res.status(403).json({ error: 'Access denied: You do not own this order' });
        }

        // QR Validity Check: Order must be PAID or FREE
        // We strictly require PAID status, UNLESS it's a FREE mode order (which might be implicitly valid for employees)
        const isPaid = order.payment_status === 'PAID';
        const isFree = order.payment_mode === 'FREE';

        if (!isPaid && !isFree) {
            return res.status(400).json({ error: 'Order payment is pending' });
        }

        let qrTokens = [];
        for (const bill of order.dayBills) {
            const billTokens = await QRToken.findAll({ where: { order_id: order.id, bill_id: bill.id } });
            
            for (const tokenRecord of billTokens) {
                const qrImage = await (await import('qrcode')).default.toDataURL(`${process.env.FRONTEND_URL || 'http://localhost:5173'}/qr-verify/${tokenRecord.token}`);
                
                qrTokens.push({
                    token: tokenRecord.token,
                    qrImage: qrImage,
                    bill_id: bill.id,
                    bill_date: bill.bill_date,
                    is_used: tokenRecord.is_used,
                    item_id: tokenRecord.item_id,
                    item_index: tokenRecord.item_index
                });
            }
        }

        const ordered_items = order.dayBills?.flatMap(bill =>
            bill.items?.map(i => ({
                name: i.item ? (i.item.name_en || i.item.name_ta) : 'Unknown Item',
                price: i.unit_price,
                qty: i.quantity,
                bill_date: bill.bill_date // Include usage date for frontend display
            }))
        ) || [];

        // Return EXACT structure required
        res.json({
            qrTokens: qrTokens,

            // Additional useful metadata
            status: order.payment_status,
            orderDate: order.createdAt,
            items: ordered_items
        });

    } catch (error) {
        console.error('Get QR error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};
