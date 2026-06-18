import { Item } from '../models/index.js';
import { Op } from 'sequelize';
import { deleteImage } from '../middleware/upload.js';
import path from 'path';
import sequelize from '../config/database.js';
import { parseExcel } from '../services/excelService.js';

export const getItems = async (req, res) => {
    try {
        const {
            page = 1,
            limit = 10,
            unit_id,
            category,
            is_active,
            search,
            created_start,
            created_end
        } = req.query;

        const offset = (page - 1) * limit;
        const where = {};

        // Search
        if (search) {
            where[Op.or] = [
                { name_en: { [Op.like]: `%${search}%` } },
                { name_ta: { [Op.like]: `%${search}%` } },
                { description_en: { [Op.like]: `%${search}%` } },
                { description_ta: { [Op.like]: `%${search}%` } }
            ];
        }

        // Filters

        if (category) where.category = category;

        // Default to active only unless specified, or if user is admin/unit_admin (Requirement 1)
        if (is_active !== undefined) {
            where.is_active = is_active === 'true' || is_active === true;
        } else if (!['admin', 'unit_admin'].includes(req.userRole?.toLowerCase())) {
            // For non-admins (employees/kiosk), only show active items
            where.is_active = true;
        }
        // If user is admin and is_active is undefined, we don't add it to where (show all)

        // Date Range (Creation Date)
        if (created_start && created_end) {
            where.createdAt = { [Op.between]: [new Date(created_start), new Date(created_end)] };
        } else if (created_start) {
            where.createdAt = { [Op.gte]: new Date(created_start) };
        } else if (created_end) {
            where.createdAt = { [Op.lte]: new Date(created_end) };
        }

        const { count, rows } = await Item.findAndCountAll({
            where,
            order: [['name_en', 'ASC']],
            limit: parseInt(limit),
            offset: parseInt(offset),
            distinct: true
        });

        res.json({
            items: rows,
            totalPages: Math.ceil(count / limit),
            currentPage: parseInt(page),
            totalItems: count
        });
    } catch (error) {
        console.error('Get items error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const getItemById = async (req, res) => {
    try {
        const item = await Item.findByPk(req.params.id);

        if (!item) {
            return res.status(404).json({ error: 'Item not found' });
        }



        res.json(item);
    } catch (error) {
        console.error('Get item error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const createItem = async (req, res) => {
    try {
        const { name_en, name_ta, price, unit_id, is_active, description_en, description_ta, category } = req.body;

        if (!name_en || !name_ta || !price) {
            return res.status(400).json({ error: 'Missing required fields' });
        }

        const imagePath = req.file ? `/uploads/items/${req.file.filename}` : null;

        const item = await Item.create({
            name_en,
            name_ta,
            description_en,
            description_ta,
            category: category || 'General',
            price: parseFloat(price),
            // unit_id removed
            is_active: is_active === 'true' || is_active === true,
            image_path: imagePath
        });

        const itemWithUnit = await Item.findByPk(item.id);

        // Emit real-time update
        req.app.get('io').emit('item_updated', { action: 'create', item: itemWithUnit });

        res.status(201).json(itemWithUnit);
    } catch (error) {
        console.error('Create item error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const updateItem = async (req, res) => {
    try {
        const item = await Item.findByPk(req.params.id);

        if (!item) {
            return res.status(404).json({ error: 'Item not found' });
        }



        const { name_en, name_ta, price, unit_id, is_active, description_en, description_ta, category } = req.body;

        // Delete old image if new one is uploaded
        if (req.file && item.image_path) {
            deleteImage(item.image_path);
        }

        const imagePath = req.file ? `/uploads/items/${req.file.filename}` : item.image_path;

        await item.update({
            name_en: name_en || item.name_en,
            name_ta: name_ta || item.name_ta,
            description_en: description_en !== undefined ? description_en : item.description_en,
            description_ta: description_ta !== undefined ? description_ta : item.description_ta,
            category: category || item.category,
            price: price ? parseFloat(price) : item.price,
            price: price ? parseFloat(price) : item.price,
            // unit_id removed
            is_active: is_active !== undefined ? (is_active === 'true' || is_active === true) : item.is_active,
            image_path: imagePath
        });

        const updatedItem = await Item.findByPk(item.id);

        // Emit real-time update
        req.app.get('io').emit('item_updated', { action: 'update', item: updatedItem });

        res.json(updatedItem);
    } catch (error) {
        console.error('Update item error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};
export const deleteItem = async (req, res) => {
    try {
        const { id } = req.params;
        console.log(`[DELETE ITEM] ID: ${id}`);

        // 1. Verify item exists first
        const item = await Item.findByPk(id, { paranoid: false });
        if (!item) {
            return res.status(404).json({ error: 'Item not found in database' });
        }

        // 2. Multi-stage fail-safe update
        try {
            await sequelize.query(
                "UPDATE items SET is_active = 0, deleted_at = NOW() WHERE id = ?",
                { replacements: [id] }
            );
        } catch (sqlError) {
            console.warn(`[DELETE ITEM] Full soft-delete failed, trying fallback: ${sqlError.message}`);
            await sequelize.query(
                "UPDATE items SET is_active = 0 WHERE id = ?",
                { replacements: [id] }
            );
        }

        // 3. Emit real-time update (with safety check)
        const io = req.app.get('io');
        if (io) {
            io.emit('item_updated', { action: 'delete', id });
        }

        res.json({ 
            success: true, 
            message: 'Item deactivated and soft-deleted successfully'
        });
    } catch (error) {
        console.error('[DELETE ITEM] Critical Error:', error);
        res.status(500).json({ 
            error: 'Delete failed: Server or Database Error', 
            details: error.message,
            stack: process.env.NODE_ENV === 'development' ? error.stack : undefined
        });
    }
};

export const getItemFilters = async (req, res) => {
    try {
        const where = { is_active: true };
        if (req.query.unit_id) {
            // unit_id filter ignored as column is removed
        }

        const categories = await Item.findAll({
            attributes: [[sequelize.fn('DISTINCT', sequelize.col('category')), 'category']],
            where
        });

        res.json({
            categories: categories.map(c => c.category).filter(Boolean)
        });
    } catch (error) {
        console.error('Get filters error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const bulkUploadItems = async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ error: 'No file uploaded' });
        }

        const data = parseExcel(req.file.path);

        if (!data || data.length === 0) {
            return res.status(400).json({ error: 'Excel file is empty' });
        }

        const results = {
            success: 0,
            failed: 0,
            errors: []
        };

        // Cache units for validation - REMOVED
        // const units = await Unit.findAll();
        // const unitMap = new Map(units.map(u => [u.code, u.id]));
        // const unitIdMap = new Map(units.map(u => [u.id, u.id]));

        for (const [index, row] of data.entries()) {
            try {
                // Helper to get value
                const getValue = (keys) => {
                    for (const key of keys) {
                        if (row[key] !== undefined) return row[key];
                    }
                    return null;
                };

                const name_en = getValue(['Name (English)', 'name_en', 'Name En', 'Item Name']);
                const name_ta = getValue(['Name (Tamil)', 'name_ta', 'Name Ta', 'Tamil Name']);
                const price = getValue(['Price', 'price', 'Amount', 'Rate']);
                const category = getValue(['Category', 'category']) || 'General';
                const description_en = getValue(['Description (English)', 'description_en']);
                const description_ta = getValue(['Description (Tamil)', 'description_ta']);

                if (!name_en || !name_ta || !price) {
                    throw new Error(`Missing required fields in row ${index + 1}: Name En, Name Ta, and Price are required.`);
                }

                await Item.create({
                    name_en,
                    name_ta,
                    description_en,
                    description_ta,
                    category,
                    price: parseFloat(price),
                    // unit_id removed
                    is_active: true
                });

                results.success++;
            } catch (err) {
                results.failed++;
                results.errors.push({ row: index + 1, error: err.message });
            }
        }

        res.json({
            message: 'Bulk upload processing complete',
            results
        });

    } catch (error) {
        console.error('Bulk upload items error:', error);
        res.status(500).json({ error: error.message || 'Internal server error' });
    }
};
