import express from 'express';
import { User, Unit } from '../models/index.js';
import { Op } from 'sequelize';
import { requireAuth, authorize, ensureUnitAccess } from '../middleware/auth.js';

const router = express.Router();

// Get all users (Authenticated users can view, scoped by unit)
router.get('/', requireAuth, ensureUnitAccess, async (req, res) => {
  try {
    const { search, role, unit_id, start_date, end_date, page = 1, limit = 10 } = req.query;
    let pageNum = parseInt(page) || 1;
    let limitNum = parseInt(limit) || 10;
    let offset = (pageNum - 1) * limitNum;

    if (req.query.export_pdf === 'true') {
      limitNum = 2000;
      offset = 0;
    }
    const where = {};

    // Search by username
    if (search) {
      where.username = { [Op.like]: `%${search}%` };
    }

    // Filters
    if (role) where.role = role;
    if (unit_id) where.unit_id = unit_id;
    if (req.query.is_active !== undefined) {
      where.is_active = req.query.is_active === 'true';
    }

    // Date Range
    if (start_date && end_date) {
      where.createdAt = { [Op.between]: [new Date(start_date), new Date(end_date)] };
    }

    const { count, rows } = await User.findAndCountAll({
      where,
      attributes: ['id', 'username', 'role', 'unit_id', 'is_active', 'createdAt'],
      include: [{
        model: Unit,
        as: 'unit',
        attributes: ['id', 'name'],
        required: false
      }],
      order: [['createdAt', 'DESC']],
      limit: parseInt(limit),
      offset: parseInt(offset)
    });

    if (req.query.export_pdf === 'true') {
      const { buildPdfStream, generateUsersPDF } = await import('../services/pdf.js');
      return buildPdfStream((doc) => generateUsersPDF(doc, rows), res);
    }

    res.json({
      users: rows,
      totalPages: Math.ceil(count / limit),
      currentPage: parseInt(page),
      totalUsers: count
    });
  } catch (error) {
    console.error('Get users error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Get single user
router.get('/:id', requireAuth, ensureUnitAccess, async (req, res) => {
  try {
    const user = await User.findByPk(req.params.id, {
      attributes: ['id', 'username', 'role', 'unit_id', 'createdAt'],
      include: [{
        model: Unit,
        as: 'unit',
        attributes: ['id', 'name'],
        required: false
      }]
    });

    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    // Enforce Isolation
    if (req.dbUnitFilter && user.unit_id !== req.dbUnitFilter.unit_id) {
      // Allow seeing Admin users? Probably not.
      // Allow seeing users with NO unit (Globals)? Probably not for Unit Admin.
      return res.status(403).json({ error: 'Forbidden: Access restricted' });
    }

    res.json(user);
  } catch (error) {
    console.error('Get user error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Create user (Admin & Unit Admin)
router.post('/', requireAuth, authorize(['admin']), ensureUnitAccess, async (req, res) => {
  try {
    const { username, password, role, unit_id, is_active } = req.body;

    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password are required' });
    }

    const validRoles = ['admin', 'user', 'chef', 'unit_admin'];
    if (role && !validRoles.includes(role)) {
      return res.status(400).json({ error: 'Invalid role' });
    }

    // Privilege Escalation Prevention
    if (req.userRole !== 'admin') {
      if (role === 'admin') {
        return res.status(403).json({ error: 'Forbidden: Cannot create administrative accounts' });
      }
    }

    const finalRole = role || 'user';

    // Validation
    if (['user', 'chef'].includes(finalRole) && !unit_id) {
      // Note: unit_id is likely auto-filled by ensureUnitAccess for non-admins
      return res.status(400).json({ error: 'Unit assignment is required for this role' });
    }

    if (unit_id) {
      const unit = await Unit.findByPk(unit_id);
      if (!unit) {
        return res.status(400).json({ error: 'Invalid unit selected' });
      }
    }

    const user = await User.create({
      username,
      password_hash: password, // Will be hashed by hook
      role: finalRole,
      unit_id: finalRole === 'admin' ? null : unit_id,
      is_active: is_active !== undefined ? is_active : true
    });

    const userWithUnit = await User.findByPk(user.id, {
      include: [{
        model: Unit,
        as: 'unit',
        attributes: ['id', 'name']
      }]
    });

    res.status(201).json({
      id: userWithUnit.id,
      username: userWithUnit.username,
      role: userWithUnit.role,
      unit_id: userWithUnit.unit_id,
      is_active: userWithUnit.is_active,
      unit: userWithUnit.unit,
      createdAt: userWithUnit.createdAt
    });
  } catch (error) {
    console.error('Create user error:', error);
    if (error.name === 'SequelizeUniqueConstraintError') {
      return res.status(400).json({ error: 'Username already exists' });
    }
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Update user
router.put('/:id', requireAuth, authorize(['admin']), ensureUnitAccess, async (req, res) => {
  try {
    const user = await User.findByPk(req.params.id);

    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    // Role Check: Cannot edit users outside unit
    if (req.dbUnitFilter && user.unit_id !== req.dbUnitFilter.unit_id) {
      return res.status(403).json({ error: 'Forbidden: Cannot modify users from other units' });
    }

    // Role Check: Unit Admin cannot edit Admin profiles
    if (req.userRole !== 'admin' && user.role === 'admin') {
      return res.status(403).json({ error: 'Forbidden: Cannot modify admin accounts' });
    }

    const { username, password, role, unit_id, is_active } = req.body;

    const updateData = {};
    if (username) updateData.username = username;
    if (password) updateData.password_hash = password;
    if (is_active !== undefined) updateData.is_active = is_active;

    if (role) {
      if (req.userRole !== 'admin' && (role === 'admin')) {
        return res.status(403).json({ error: 'Forbidden: Cannot elevate privileges' });
      }
      updateData.role = role;
    }

    // Handle unit_id update
    if (unit_id !== undefined) {
      // Unit Admin cannot change unit_id really (it's forced to their own), but if they send it, it matches.
      updateData.unit_id = unit_id;
    }

    // Ensure admin role stays unit-less if updated by admin
    if (updateData.role === 'admin') {
      updateData.unit_id = null;
    }

    await user.update(updateData);

    const updatedUser = await User.findByPk(user.id, {
      include: [{
        model: Unit,
        as: 'unit',
        attributes: ['id', 'name']
      }]
    });

    res.json({
      id: updatedUser.id,
      username: updatedUser.username,
      role: updatedUser.role,
      unit_id: updatedUser.unit_id,
      is_active: updatedUser.is_active,
      unit: updatedUser.unit,
      createdAt: updatedUser.createdAt
    });
  } catch (error) {
    console.error('Update user error:', error);
    if (error.name === 'SequelizeUniqueConstraintError') {
      return res.status(400).json({ error: 'Username already exists' });
    }
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Delete user
router.delete('/:id', requireAuth, authorize(['admin']), ensureUnitAccess, async (req, res) => {
  try {
    const user = await User.findByPk(req.params.id);

    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    // Enforce Isolation
    if (req.dbUnitFilter && user.unit_id !== req.dbUnitFilter.unit_id) {
      return res.status(403).json({ error: 'Forbidden: Access restricted' });
    }
    // Prevent deletion of Admins by Non-Admins
    if (req.userRole !== 'admin' && user.role === 'admin') {
      return res.status(403).json({ error: 'Forbidden: Cannot delete admins' });
    }

    // Prevent deleting yourself
    if (user.id === req.userId) {
      return res.status(400).json({ error: 'Cannot delete your own account' });
    }

    await user.destroy();

    res.json({ success: true });
  } catch (error) {
    console.error('Delete user error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;

