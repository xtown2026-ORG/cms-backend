import jwt from 'jsonwebtoken';
import { User, Unit, Employee } from '../models/index.js';
import { Op } from 'sequelize';
import crypto from 'crypto';

const generateToken = (user) => {
    return jwt.sign(
        {
            id: user.id,
            role: user.role,
            unit_id: user.unit_id
        },
        process.env.JWT_SECRET || 'change_this_secret',
        { expiresIn: '24h' }
    );
};

export const login = async (req, res) => {
    try {
        console.log('[LOGIN] Request received:', req.body.username);
        const { username, password } = req.body;

        if (!username || !password) {
            console.log('[LOGIN] Missing username or password');
            return res.status(400).json({ error: 'Username and password are required' });
        }

        console.log('[LOGIN] Finding user...');
        const user = await User.findOne({
            where: { username },
            include: [{ model: Unit, as: 'unit' }]
        });

        if (!user || user.is_active === false) {
            console.log('[LOGIN] User not found or inactive');
            return res.status(401).json({ error: 'Invalid credentials or inactive account' });
        }

        console.log('[LOGIN] User found, comparing password...');
        // Wrap bcrypt in try/catch to identify crashes
        let isValid = false;
        try {
            isValid = await user.comparePassword(password);
            console.log('[LOGIN] Password comparison result:', isValid);
        } catch (bcryptErr) {
            console.error('[LOGIN] bcrypt error:', bcryptErr);
            throw bcryptErr;
        }

        if (!isValid) {
            return res.status(401).json({ error: 'Invalid credentials' });
        }

        console.log('[LOGIN] Generating token...');
        const token = generateToken(user);

        console.log('[LOGIN] Successful login');
        res.json({
            token,
            user: {
                id: user.id,
                username: user.username,
                role: user.role,
                unit_id: user.unit_id,
                unit: user.unit
            }
        });

    } catch (error) {
        console.error('[LOGIN] Login error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const employeeLogin = async (req, res) => {
    try {
        const { emp_code, password } = req.body;

        if (!emp_code || !password) {
            return res.status(400).json({ error: 'Employee code and password are required' });
        }

        // Map emp_code input to EmpIdno column
        const employee = await Employee.findOne({
            where: { EmpIdno: emp_code }
        });

        if (!employee || !employee.is_active) {
            return res.status(401).json({ error: 'Invalid credentials or inactive account' });
        }

        let isValid = false;

        // Check password. Model seemingly doesn't have comparePassword, assume plain text or implement check.
        // If it DOES have it (added via prototype elsewhere), use it.
        if (typeof employee.comparePassword === 'function') {
            isValid = await employee.comparePassword(password);
        } else {
            // Fallback to simple comparison
            isValid = (employee.password === password);
        }

        // Allow login if password matches emp_code (Default password logic from legacy code)
        if (!isValid && password === emp_code) {
            isValid = true;
        }

        if (!isValid) {
            return res.status(401).json({ error: 'Invalid credentials' });
        }

        // Resolve unit info for employee
        let assignedUnit = null;
        if (employee.DivisionUnit) { // Map DivisionUnit
            assignedUnit = await Unit.findOne({ where: { name: employee.DivisionUnit } });

            if (!assignedUnit) {
                assignedUnit = await Unit.findOne({
                    where: {
                        name: { [Op.like]: `%${employee.DivisionUnit}%` }
                    }
                });
            }
        }

        // Fallback: Use first unit if mapping failed
        if (!assignedUnit) {
            assignedUnit = await Unit.findOne();
        }

        // Generate token for employee. 
        const token = jwt.sign(
            {
                id: employee.id,
                role: 'employee',
                emp_code: employee.EmpIdno, // Map EmpIdno
                name: employee.Name, // Map Name
                unit_id: assignedUnit ? assignedUnit.id : null
            },
            process.env.JWT_SECRET || 'change_this_secret',
            { expiresIn: '24h' }
        );

        res.json({
            token,
            user: {
                id: employee.id,
                username: employee.EmpIdno,
                name: employee.Name,
                role: 'employee',
                emp_code: employee.EmpIdno,
                unit_id: assignedUnit ? assignedUnit.id : null,
                unit: assignedUnit
            }
        });

    } catch (error) {
        console.error('Employee login error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const logout = (req, res) => {
    // Since JWT is stateless, logout is mostly on client side (deleting token).
    // If sessions are used, destroy it.
    if (req.session) {
        req.session.destroy();
    }
    res.json({ message: 'Logged out successfully' });
};

export const getMe = async (req, res) => {
    try {
        if (req.userRole === 'employee') {
            const employee = await Employee.findByPk(req.userId);
            if (!employee) {
                return res.status(404).json({ error: 'Employee not found' });
            }

            // Resolve unit info for employee similar to login logic
            let assignedUnit = null;
            if (employee.DivisionUnit) { // Map DivisionUnit
                assignedUnit = await Unit.findOne({ where: { name: employee.DivisionUnit } });

                if (!assignedUnit) {
                    assignedUnit = await Unit.findOne({
                        where: {
                            name: { [Op.like]: `%${employee.DivisionUnit}%` }
                        }
                    });
                }
            }

            // Fallback: Use first unit if mapping failed
            if (!assignedUnit) {
                assignedUnit = await Unit.findOne();
            }

            return res.json({
                id: employee.id,
                username: employee.EmpIdno,
                name: employee.Name,
                role: 'employee',
                emp_code: employee.EmpIdno,
                unit: assignedUnit
            });
        }

        const user = await User.findByPk(req.userId, {
            include: [{ model: Unit, as: 'unit' }],
            attributes: { exclude: ['password_hash'] }
        });

        if (!user) {
            return res.status(404).json({ error: 'User not found' });
        }

        res.json(user);
    } catch (error) {
        console.error('Get me error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};


