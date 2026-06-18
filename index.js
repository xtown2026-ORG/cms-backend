import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import session from 'express-session';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer } from 'http';
import { Server } from 'socket.io';
import fs from 'fs';

// Database
import sequelize from './config/database.js';
import './models/index.js';

// Routes
import authRoutes from './routes/auth.js';
import itemRoutes from './routes/items.js';
import unitRoutes from './routes/units.js';
import orderRoutes from './routes/orders.js';
import logRoutes from './routes/logs.js';
import userRoutes from './routes/users.js';
import dashboardRoutes from './routes/dashboard.js';
import employeeRoutes from './routes/employee.js';
import menuRoutes from './routes/menu.js';
import mealPlanRoutes from './routes/mealPlan.js';
import kitchenRoutes from './routes/kitchen.js';
import webhooksRoute from './routes/webhooks.js';



const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 5005;

/* =======================
   CORS CONFIG (DYNAMIC)
======================= */
const corsOriginResolver = (origin, callback) => {
    const allowed = [
        process.env.FRONTEND_URL,
        'http://localhost:5173',
        'http://127.0.0.1:5173'
    ].filter(Boolean);

    if (!origin || allowed.includes(origin) || origin.startsWith('http://192.168.') || origin.startsWith('http://10.')) {
        callback(null, true);
    } else {
        console.log('Blocked by CORS:', origin);
        callback(new Error('Not allowed by CORS'));
    }
};

app.use(cors({
    origin: corsOriginResolver,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization']
}));

/* =======================
   BODY PARSER
======================= */
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

/* =======================
   SESSION CONFIG (FIXED)
======================= */
app.use(session({
    name: 'prithvi.sid',
    secret: process.env.SESSION_SECRET || 'prithvi-cms-secret',
    resave: false,
    saveUninitialized: false,
    cookie: {
        secure: process.env.NODE_ENV === 'production',
        httpOnly: true,
        sameSite: 'lax',
        maxAge: 24 * 60 * 60 * 1000
    }
}));

/* =======================
   STATIC FILES
======================= */
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

/* =======================
   ROOT
======================= */
app.get('/', (_, res) => {
    res.status(200).send('Prithvi CMS Server Running');
});

/* =======================
   HTTP & SOCKET.IO (PRE-GLOBAL)
======================= */
const httpServer = createServer(app);
const io = new Server(httpServer, {
    cors: {
        origin: corsOriginResolver,
        methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
        credentials: true
    }
});
app.set('io', io);

/* =======================
   API ROUTES
======================= */
app.use('/api/auth', authRoutes);
app.use('/api/items', itemRoutes);
app.use('/api/units', unitRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/logs', logRoutes);
app.use('/api/users', userRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/employees', employeeRoutes);
app.use('/api/menu', menuRoutes);
app.use('/api/meal-plans', mealPlanRoutes);
app.use('/api/kitchen', kitchenRoutes);
app.use('/api/webhooks', webhooksRoute);

/* =======================
   ERROR HANDLER (IMPROVED)
======================= */
app.use((err, req, res, next) => {
    console.error('❌ GLOBAL SERVER ERROR:', err);
    res.status(err.status || 500).json({
        success: false,
        error: err.message || 'Internal Server Error',
        details: err.details || err.message,
        stack: process.env.NODE_ENV === 'development' ? err.stack : undefined
    });
});

/* =======================
   HTTP & SOCKET.IO (MOVED TO TOP)
======================= */

/* =======================
   START SERVER
======================= */
const startServer = async () => {
    try {
        await sequelize.authenticate();
        console.log(' Database connected');

        // --- PRE-SYNC DATA INTEGRITY PATCH ---
        try {
            console.log(' Running pre-sync data integrity cleanup...');
            
            // 1. Remove orphaned order_items that cause Sync to fail
            await sequelize.query(`
                DELETE FROM order_items 
                WHERE order_day_bill_id NOT IN (SELECT id FROM order_day_bills)
                OR order_day_bill_id IS NULL
            `);
            
            // 2. Force update role ENUM to include unit_admin
            await sequelize.query(`
                ALTER TABLE users 
                MODIFY COLUMN role 
                ENUM('admin', 'user', 'chef', 'unit_admin') 
                NOT NULL DEFAULT 'user'
            `);

            // 3. Ensure deleted_at exists for soft deletes
            const checkAndAddDeletedAt = async (tableName) => {
                const [columns] = await sequelize.query(`SHOW COLUMNS FROM ${tableName} LIKE 'deleted_at'`);
                if (columns.length === 0) {
                    await sequelize.query(`ALTER TABLE ${tableName} ADD COLUMN deleted_at DATETIME NULL`);
                    console.log(` Added deleted_at to ${tableName}`);
                }
            };

            await checkAndAddDeletedAt('items');
            await checkAndAddDeletedAt('orders');
            await checkAndAddDeletedAt('order_day_bills');
            await checkAndAddDeletedAt('order_items');

            // 4. Ensure QRToken has required fields for individual printing
            const checkAndAddQRColumn = async (colName, definition) => {
                const [cols] = await sequelize.query(`SHOW COLUMNS FROM qr_tokens LIKE '${colName}'`);
                if (cols.length === 0) {
                    await sequelize.query(`ALTER TABLE qr_tokens ADD COLUMN ${colName} ${definition}`);
                    console.log(` Added ${colName} to qr_tokens`);
                }
            };
            await checkAndAddQRColumn('item_id', 'INT NULL');
            await checkAndAddQRColumn('item_index', 'INT NOT NULL DEFAULT 0');
            
            console.log(' Pre-sync patch completed successfully');
        } catch (patchError) {
            console.warn(' Pre-sync patch warning (continuing...):', patchError.message);
        }

        // Avoid alter:true in production
        await sequelize.sync({ alter: process.env.NODE_ENV !== 'production' });

        // Ensure uploads directory exists
        const uploadDir = path.join(__dirname, 'uploads');
        if (!fs.existsSync(uploadDir)) {
            fs.mkdirSync(uploadDir, { recursive: true });
        }

        const getLocalIp = async () => {
            const { networkInterfaces } = await import('os');
            const nets = networkInterfaces();
            for (const name of Object.keys(nets)) {
                for (const net of nets[name]) {
                    if (net.family === 'IPv4' && !net.internal) {
                        return net.address;
                    }
                }
            }
            return 'localhost';
        };

        httpServer.listen(PORT, '0.0.0.0', async () => {
            const ip = await getLocalIp();
            console.log(` Server running on port ${PORT}`);
            console.log(` WebSocket ready on ws://${ip}:${PORT}`);
            console.log(` Network URL: http://${ip}:${PORT}`);
        });

    } catch (error) {
        console.error(' Server startup failed:', error);

        process.exit(1);
    }
};

startServer();
