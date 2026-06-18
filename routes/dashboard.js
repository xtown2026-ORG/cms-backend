import express from 'express';
import { Op } from 'sequelize';
import { Order, OrderDayBill, OrderItem, Item, Unit } from '../models/index.js';
import { requireAdmin } from '../middleware/auth.js';

const router = express.Router();

// Get aggregated dashboard summary: counts/totals by mode + product summary
router.get('/summary', requireAdmin, async (req, res) => {
  try {
    const start_date = req.query.start_date || req.query.startDate;
    const end_date = req.query.end_date || req.query.endDate;
    const { unit_id, payment_mode, paymentMode } = req.query;
    const selectedMode = payment_mode || paymentMode;

    const now = new Date();
    const todayStr = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(now);

    const billWhere = {};
    if (start_date && end_date) {
      billWhere.bill_date = { [Op.between]: [start_date, end_date] };
    } else if (start_date) {
      billWhere.bill_date = { [Op.gte]: start_date };
    } else if (end_date) {
      billWhere.bill_date = { [Op.lte]: end_date };
    } else {
      // DEFAULT: Strictly filter for Today if no range is provided
      billWhere.bill_date = todayStr;
    }

    const orderWhere = {
      payment_status: 'PAID'
    };
    if (unit_id && unit_id !== 'all' && unit_id !== '') {
      orderWhere.unit_id = unit_id;
    }
    if (selectedMode && selectedMode !== 'all' && selectedMode !== '') {
      orderWhere.payment_mode = selectedMode;
    }

    const bills = await OrderDayBill.findAll({
      where: billWhere,
      subQuery: false,
      include: [
        {
          model: Order,
          as: 'order',
          where: orderWhere,
          required: true,
          include: [{
            model: Unit,
            as: 'unit',
            required: false,
            attributes: ['id', 'name']
          }]
        },
        {
          model: OrderItem,
          as: 'items',
          required: true,
          include: [{
            model: Item,
            as: 'item',
            attributes: ['id', 'name_en', 'name_ta']
          }]
        }
      ]
    });

    const modes = {
      CASH: { count: 0, total: 0, totalQty: 0 },
      UPI: { count: 0, total: 0, totalQty: 0 },
      FREE: { count: 0, total: 0, totalQty: 0 },
      GUEST: { count: 0, total: 0, totalQty: 0 }
    };

    const itemMap = new Map();
    const dailyMap = new Map();
    const unitStatsMap = new Map();
    const uniqueOrdersOverall = new Set();
    const uniqueOrdersToday = new Set();

    const UNIT_CODE_MAP = {
      1: 'KDM',
      2: 'SPT',
      3: 'MGL',
      4: 'PML',
      5: 'VED'
    };

    // Today's summary stats (IST - Asia/Kolkata) - using todayStr from above
    let todayTotalQuantity = 0;
    const todayItemMap = new Map();

    bills.forEach((bill) => {
      const mode = bill.order?.payment_mode;
      const status = bill.order?.payment_status;
      const isPrinted = bill.is_printed;
      const amount = parseFloat(bill.amount || 0);
      const isToday = bill.bill_date === todayStr;
      const unitId = bill.order?.unit_id;
      const unitCode = UNIT_CODE_MAP[unitId] || 'Unknown';
      const unitName = bill.order?.unit?.name || unitCode;

      // Include in totals if it is PAID
      let includeForTotals = (status === 'PAID');

      if (modes[mode] && includeForTotals) {
        modes[mode].count += 1;
        modes[mode].total += amount;
        uniqueOrdersOverall.add(bill.order_id);

        if (isToday) {
          uniqueOrdersToday.add(bill.order_id);
        }

        // Unit Stats Initialization
        if (unitId && !unitStatsMap.has(unitId)) {
          unitStatsMap.set(unitId, {
            unit_id: unitId,
            name: unitName,
            revenue: 0,
            count: 0,
            itemCount: 0,
            modes: { CASH: 0, UPI: 0, FREE: 0, GUEST: 0 },
            items: new Map()
          });
        }
        const u = unitId ? unitStatsMap.get(unitId) : null;
        if (u) {
          u.revenue += amount;
          u.count += 1;
          if (u.modes[mode] !== undefined) u.modes[mode] += amount;
        }

        const currentDay = dailyMap.get(bill.bill_date) || { count: 0, amount: 0, totalQty: 0, uniqueOrders: new Set() };
        currentDay.count += 1;
        currentDay.uniqueOrders.add(bill.order_id);
        currentDay.amount += amount;

        (bill.items || []).forEach((item) => {
          const qty = parseFloat(item.quantity || 0);
          const total = parseFloat(item.total_price || 0);

          modes[mode].totalQty += qty;
          currentDay.totalQty += qty;
          if (isToday) {
            todayTotalQuantity += qty;
          }
          if (u) {
            u.itemCount += qty;
          }

          const itemDetail = item.item;
          if (!itemDetail) return;

          const key = itemDetail.id;

          // Unit specific item summary
          if (u) {
            const existingUnitItem = u.items.get(key) || {
              id: itemDetail.id,
              name: itemDetail.name_en,
              quantity: 0
            };
            existingUnitItem.quantity += qty;
            u.items.set(key, existingUnitItem);
          }

          // Global map for range
          const existing = itemMap.get(key) || {
            product_id: itemDetail.id,
            name_en: itemDetail.name_en,
            name_ta: itemDetail.name_ta,
            totalQty: 0,
            totalAmount: 0
          };
          existing.totalQty += qty;
          existing.totalAmount += total;
          itemMap.set(key, existing);

          // Today's specific map
          if (isToday) {
            const existingToday = todayItemMap.get(key) || {
              product_id: itemDetail.id,
              name_en: itemDetail.name_en,
              name_ta: itemDetail.name_ta,
              totalQty: 0,
              totalAmount: 0
            };
            existingToday.totalQty += qty;
            existingToday.totalAmount += total;
            todayItemMap.set(key, existingToday);
          }
        });
        dailyMap.set(bill.bill_date, currentDay);
      }
    });

    const overall = Object.values(modes).reduce(
      (acc, m) => ({
        count: acc.count + m.count,
        total: acc.total + m.total,
        totalQty: acc.totalQty + (m.totalQty || 0)
      }),
      { count: 0, total: 0, totalQty: 0 }
    );

    // Filter DailySeries for UPI specific breakdown
    const upiDailyMap = new Map();
    bills.forEach((bill) => {
      if (bill.order?.payment_mode === 'UPI' && (bill.order.payment_status === 'PAID')) {
        const amount = parseFloat(bill.amount || 0);
        const current = upiDailyMap.get(bill.bill_date) || { count: 0, amount: 0 };
        current.count += 1;
        current.amount += amount;
        upiDailyMap.set(bill.bill_date, current);
      }
    });

    const upiDailySeries = Array.from(upiDailyMap.entries())
      .map(([date, values]) => ({ date, ...values }))
      .sort((a, b) => new Date(a.date) - new Date(b.date));

    const products = Array.from(itemMap.values()).sort((a, b) => b.totalAmount - a.totalAmount);
    const todayProducts = Array.from(todayItemMap.values()).sort((a, b) => b.totalQty - a.totalQty);

    const dailySeries = Array.from(dailyMap.entries())
      .map(([date, values]) => ({ date, ...values }))
      .sort((a, b) => new Date(a.date) - new Date(b.date));

    const unitStats = Array.from(unitStatsMap.values()).map(u => ({
      ...u,
      items: Array.from(u.items.values()).sort((a, b) => b.quantity - a.quantity)
    })).sort((a, b) => b.revenue - a.revenue);

    const results = {
      modes,
      overall: {
        ...overall,
        count: uniqueOrdersOverall.size
      },
      products,
      dailySeries: dailySeries.map(day => {
        const d = dailyMap.get(day.date);
        return {
          ...day,
          count: d ? d.uniqueOrders.size : day.count
        };
      }),
      unitStats, // Return the unit-wise breakdown
      billsCount: uniqueOrdersOverall.size,
      today: {
        totalOrders: uniqueOrdersToday.size,
        totalQuantity: todayTotalQuantity,
        itemSummary: todayProducts
      },
      upiDailySeries // Return the newly calculated series
    };

    if (req.query.export_pdf === 'true') {
      const { buildPdfStream, generateDashboardPDF } = await import('../services/pdf.js');
      return buildPdfStream((doc) => generateDashboardPDF(doc, results), res);
    }

    res.json(results);
  } catch (error) {
    console.error('Dashboard summary error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

import { getUnitMatrix, printUnitSummaries } from '../controllers/dashboardController.js';

router.get('/matrix', requireAdmin, getUnitMatrix);
router.post('/print-summary', requireAdmin, printUnitSummaries);

export default router;


