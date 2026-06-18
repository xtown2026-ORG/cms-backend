
import { Item } from '../models/index.js';
import xlsx from 'xlsx';

// Helper: Shuffle array
const shuffle = (array) => {
    let currentIndex = array.length, randomIndex;
    while (currentIndex !== 0) {
        randomIndex = Math.floor(Math.random() * currentIndex);
        currentIndex--;
        [array[currentIndex], array[randomIndex]] = [array[randomIndex], array[currentIndex]];
    }
    return array;
};

export const generateMealPlan = async (req, res) => {
    try {
        const { startDate, export: exportType } = { ...req.query, ...req.body }; // Support both Query and Body
        const start = startDate ? new Date(startDate) : new Date();

        // 1. Fetch all active items
        const items = await Item.findAll({
            where: { is_active: true },
            attributes: ['id', 'name_en', 'price', 'image_path']
        });

        if (items.length === 0) {
            return res.status(400).json({
                error: 'No active items found to generate a meal plan. Please add items first.'
            });
        }

        const plan = [];
        const days = 30;

        // 2. Generate 30 Days
        for (let i = 0; i < days; i++) {
            const currentDate = new Date(start);
            currentDate.setDate(start.getDate() + i);

            // Format Date
            const dateStr = currentDate.toISOString().split('T')[0];
            const dayName = currentDate.toLocaleDateString('en-US', { weekday: 'long' });

            // Shuffle items for this day
            const dailyPool = shuffle([...items]);

            // Pick 3 Meals + 2 Snacks (First 5 items)
            // Since we don't have categories, we just pick 5 distinct items
            // Meal 1, Meal 2, Meal 3, Snack 1, Snack 2
            const dayMenu = {
                Date: dateStr,
                Day: dayName,
                Breakfast: dailyPool[0]?.name_en || 'N/A',
                Breakfast_Image: dailyPool[0]?.image_path || null,
                Lunch: dailyPool[1]?.name_en || 'N/A',
                Lunch_Image: dailyPool[1]?.image_path || null,
                Dinner: dailyPool[2]?.name_en || 'N/A',
                Dinner_Image: dailyPool[2]?.image_path || null,
                Snack1: dailyPool[3]?.name_en || 'N/A',
                Snack1_Image: dailyPool[3]?.image_path || null,
                Snack2: dailyPool[4]?.name_en || 'N/A',
                Snack2_Image: dailyPool[4]?.image_path || null
            };

            plan.push(dayMenu);
        }

        // 3. Handle Export (Excel or JSON)
        if (exportType === 'excel') {
            const wb = xlsx.utils.book_new();
            const ws = xlsx.utils.json_to_sheet(plan);

            // Adjust column widths
            const wscols = [
                { wch: 12 }, // Date
                { wch: 10 }, // Day
                { wch: 20 }, // Breakfast
                { wch: 20 }, // Lunch
                { wch: 20 }, // Dinner
                { wch: 15 }, // Snack 1
                { wch: 15 }  // Snack 2
            ];
            ws['!cols'] = wscols;

            xlsx.utils.book_append_sheet(wb, ws, "30-Day Meal Plan");

            const buffer = xlsx.write(wb, { type: 'buffer', bookType: 'xlsx' });

            res.setHeader('Content-Disposition', 'attachment; filename="30_Day_Meal_Plan.xlsx"');
            res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
            return res.send(buffer);
        }

        // Default: Return JSON
        res.json({
            success: true,
            count: plan.length,
            plan
        });

    } catch (error) {
        console.error('Meal Plan Error:', error);
        res.status(500).json({ error: 'Internal server error while generating plan' });
    }
};
