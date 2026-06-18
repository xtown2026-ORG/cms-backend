import { MenuPlan, Item } from '../models/index.js';
import { Op } from 'sequelize';

// Create or overwrite menu plan
export const createMenuPlan = async (req, res) => {
    try {
        console.log('Create menu plan request body:', req.body);

        let { date, meal_type, item_id, is_active } = req.body;

        if (!date || !meal_type || !item_id) {
            return res.status(400).json({ error: 'Date, meal_type, and item_id are required' });
        }

        // Ensure date is in YYYY-MM-DD format
        if (typeof date === 'string' && date.includes('T')) {
            date = date.split('T')[0];
        }

        // Validate meal_type against ENUM values
        const validMealTypes = ['Breakfast', 'Lunch', 'Dinner', 'Snack'];
        // Quick check for case sensitivity
        const matchedType = validMealTypes.find(t => t.toLowerCase() === meal_type.toString().toLowerCase());
        if (!matchedType) {
            return res.status(400).json({
                error: `Invalid meal_type: ${meal_type}. Must be one of: ${validMealTypes.join(', ')}`
            });
        }
        meal_type = matchedType; // Use the correctly capitalized version

        if (!MenuPlan) {
            throw new Error('MenuPlan model is not initialized');
        }

        // Upsert logic (Update if exists, else Create)
        const [plan, created] = await MenuPlan.findOrCreate({
            where: {
                date,
                meal_type,
                item_id: parseInt(item_id)
            },
            defaults: { is_active: is_active !== undefined ? is_active : true }
        });

        if (!created) {
            await plan.update({ is_active: is_active !== undefined ? is_active : true });
        }

        res.status(200).json({ message: 'Menu plan saved', plan });
    } catch (error) {
        console.error('Create menu plan error:', error);

        if (error.name === 'SequelizeValidationError' || error.name === 'SequelizeUniqueConstraintError') {
            return res.status(400).json({
                error: 'Validation failed',
                message: error.message,
                details: error.errors?.map(e => e.message) || []
            });
        }

        if (error.name === 'SequelizeForeignKeyConstraintError') {
            return res.status(400).json({
                error: 'Foreign key constraint error',
                message: 'Likely item_id does not exist',
                details: error.parent?.message || error.message
            });
        }

        res.status(500).json({
            error: 'Internal server error',
            details: error.message,
            stack: process.env.NODE_ENV === 'development' ? error.stack : undefined
        });
    }
};

// Get today's menu (User/Public)
export const getTodayMenu = async (req, res) => {
    try {
        const today = new Date().toISOString().split('T')[0];

        const menu = await MenuPlan.findAll({
            where: {
                date: today,
                is_active: true
            },
            include: [{
                model: Item,
                as: 'item',
                attributes: ['id', 'name_en', 'name_ta', 'price', 'image_path', 'category'],
                where: { is_active: true }
            }],
            order: [['meal_type', 'ASC']]
        });

        // Group by Meal Type
        const groupedMenu = {
            Breakfast: [],
            Lunch: [],
            Dinner: [],
            Snack: []
        };

        menu.forEach(entry => {
            if (groupedMenu[entry.meal_type]) {
                groupedMenu[entry.meal_type].push(entry.item);
            } else {
                // Handle custom meal types if any
                groupedMenu[entry.meal_type] = [entry.item];
            }
        });

        res.json({ date: today, menu: groupedMenu });
    } catch (error) {
        console.error('Get today menu error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

// Get monthly menu (Admin)
export const getMonthlyMenu = async (req, res) => {
    try {
        const { year, month } = req.query;

        if (!year || !month) {
            return res.status(400).json({ error: 'Year and Month are required' });
        }

        // Calculate start and end date
        const startDate = new Date(year, month - 1, 1);
        const endDate = new Date(year, month, 0); // Last day of month

        // Adjust for timezone (simplified) - assuming stored as DATEONLY
        const startStr = startDate.toISOString().split('T')[0];
        const endStr = endDate.toISOString().split('T')[0];

        const menu = await MenuPlan.findAll({
            where: {
                date: {
                    [Op.between]: [startStr, endStr]
                }
            },
            include: [{
                model: Item,
                as: 'item',
                attributes: ['id', 'name_en', 'name_ta', 'image_path'],
                where: { is_active: true }
            }],
            order: [['date', 'ASC'], ['meal_type', 'ASC']]
        });

        res.json(menu);
    } catch (error) {
        console.error('Get monthly menu error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

// Delete menu item
export const deleteMenuPlan = async (req, res) => {
    try {
        const { id } = req.params;
        const deleted = await MenuPlan.destroy({ where: { id } });

        if (!deleted) {
            return res.status(404).json({ error: 'Menu plan not found' });
        }

        res.json({ message: 'Menu plan deleted' });
    } catch (error) {
        console.error('Delete menu plan error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

// Update menu item
export const updateMenuPlan = async (req, res) => {
    try {
        const { id } = req.params;
        const { is_active } = req.body;

        const plan = await MenuPlan.findByPk(id);
        if (!plan) {
            return res.status(404).json({ error: 'Menu plan not found' });
        }

        await plan.update({ is_active });
        res.json({ message: 'Menu updated', plan });
    } catch (error) {
        console.error('Update menu plan error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};
