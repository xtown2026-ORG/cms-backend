import express from 'express';
import { Unit, Order } from '../models/index.js';
import { Op } from 'sequelize';
import { requireAdmin, requireAuth } from '../middleware/auth.js';
import { printBill } from '../services/printer.js';
import { OrderDayBill, OrderItem, Item } from '../models/index.js';

const router = express.Router();

// Get all units (Publicly accessible for Kiosk/Login dropdowns)
router.get('/', async (req, res) => {
  try {
    const { search, is_active, page = 1, limit = 10, start_date, end_date } = req.query;
    let pageNum = parseInt(page) || 1;
    let limitNum = parseInt(limit) || 10;
    let offset = (pageNum - 1) * limitNum;

    if (req.query.export_pdf === 'true') {
      limitNum = 2000;
      offset = 0;
    }
    const where = {};

    // Search by name
    if (search) {
      where.name = { [Op.like]: `%${search}%` };
    }

    // Users only see active units, Admin can filter
    if (req.userRole !== 'admin') {
      where.is_active = true;
    } else if (is_active !== undefined) {
      where.is_active = is_active === 'true' || is_active === true;
    }

    // Date Range
    if (start_date && end_date) {
      where.createdAt = { [Op.between]: [new Date(start_date), new Date(end_date)] };
    }

    const { count, rows } = await Unit.findAndCountAll({
      where,
      order: [['name', 'ASC']],
      limit: parseInt(limit),
      offset: parseInt(offset)
    });

    if (req.query.export_pdf === 'true') {
      if (req.userRole !== 'admin') {
        return res.status(403).json({ error: 'Access denied: Admin only' });
      }
      const { buildPdfStream, generateUnitsPDF } = await import('../services/pdf.js');
      return buildPdfStream((doc) => generateUnitsPDF(doc, rows), res);
    }

    res.json({
      units: rows,
      totalPages: Math.ceil(count / limit),
      currentPage: parseInt(page),
      totalUnits: count
    });
  } catch (error) {
    console.error('Get units error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Get single unit
router.get('/:id', requireAuth, async (req, res) => {
  try {
    const unit = await Unit.findByPk(req.params.id);

    if (!unit) {
      return res.status(404).json({ error: 'Unit not found' });
    }

    // Non-admin users can only see active units
    if (req.userRole !== 'admin' && !unit.is_active) {
      return res.status(403).json({ error: 'Access denied' });
    }

    res.json(unit);
  } catch (error) {
    console.error('Get unit error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Create unit (admin only)
router.post('/', requireAdmin, async (req, res) => {
  try {
    const { name, printer_ip, printer_port, is_active } = req.body;

    if (!name || !printer_ip) {
      return res.status(400).json({ error: 'Missing required fields' });
    }

    const unit = await Unit.create({
      name,
      printer_ip,
      printer_port: printer_port || 9100,
      is_active: is_active !== undefined ? is_active : true
    });

    res.status(201).json(unit);
  } catch (error) {
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Update unit (admin only)
router.put('/:id', requireAdmin, async (req, res) => {
  try {
    const unit = await Unit.findByPk(req.params.id);

    if (!unit) {
      return res.status(404).json({ error: 'Unit not found' });
    }

    const { name, printer_ip, printer_port, is_active } = req.body;

    await unit.update({
      name: name || unit.name,
      printer_ip: printer_ip || unit.printer_ip,
      printer_port: printer_port !== undefined ? printer_port : unit.printer_port,
      is_active: is_active !== undefined ? is_active : unit.is_active
    });

    res.json(unit);
  } catch (error) {
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Delete unit (admin only)
router.delete('/:id', requireAdmin, async (req, res) => {
  try {
    const unit = await Unit.findByPk(req.params.id);

    if (!unit) {
      return res.status(404).json({ error: 'Unit not found' });
    }

    // Check if unit has orders
    const orderCount = await Order.count({ where: { unit_id: unit.id } });
    if (orderCount > 0) {
      return res.status(400).json({ error: 'Cannot delete unit with existing orders' });
    }

    await unit.destroy();

    res.json({ success: true });
  } catch (error) {
    console.error('Delete unit error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Test print (admin only)
router.post('/:id/test-print', requireAdmin, async (req, res) => {
  try {
    const unit = await Unit.findByPk(req.params.id);

    if (!unit) {
      return res.status(404).json({ error: 'Unit not found' });
    }

    // Create a dummy order for test print
    const testOrder = {
      id: 'TEST',
      payment_mode: 'CASH'
    };

    const testBill = {
      id: 'TEST',
      bill_date: new Date().toISOString().split('T')[0],
      amount: 0
    };

    const testItems = [{
      item: {
        name_en: 'Test Item',
        name_ta: 'சோதனை பொருள்'
      },
      unit_price: 0,
      quantity: 1,
      total_price: 0
    }];

    try {
      await printBill(testBill, unit, testOrder, testItems);
      res.json({ success: true, message: 'Test print successful' });
    } catch (printError) {
      console.error('Test print error:', printError);
      res.status(500).json({ error: 'Print failed: ' + printError.message });
    }
  } catch (error) {
    console.error('Test print route error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;

