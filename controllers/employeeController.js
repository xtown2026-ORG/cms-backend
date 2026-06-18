import { Employee, Unit, sequelize } from '../models/index.js';
import { Op } from 'sequelize';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { parseExcel } from '../services/excelService.js';

/* =======================
   UTIL
======================= */

const getUUID = () => {
    if (crypto.randomUUID) return crypto.randomUUID();
    return crypto.randomBytes(16).toString('hex');
};

/* =======================
   MAPPER
======================= */

const mapEmployee = (emp) => {
    const data = emp.toJSON ? emp.toJSON() : emp;
    const parts = (data.Name || '').trim().split(/\s+/);

    return {
        id: data.id,
        emp_code: data.EmpIdno,
        first_name: parts[0] || '',
        last_name: parts.slice(1).join(' '),
        full_name: data.Name || '',
        division_unit: data.DivisionUnit || '',
        address: data.CurentAddress || '',
        residence_postal_code: data.ResidencePostalCode || '',
        residence_landline: data.ResidenceLandline || '',
        personal_email: data.PersonalEmailAddress || '',
        password: data.password || '',
        is_active: data.is_active,
        status: data.status,
        deleted: data.deleted
    };
};

/* =======================
   GET ALL
======================= */

export const getAllEmployees = async (req, res) => {
    try {
        const { search, page = 1, limit = 10, is_active, division_unit_id } = req.query;
        const offset = (page - 1) * limit;

        const where = { deleted: 0 };

        if (search) {
            where[Op.or] = [
                { Name: { [Op.like]: `%${search}%` } },
                { EmpIdno: { [Op.like]: `%${search}%` } }
            ];
        }

        if (is_active !== undefined) {
            where.is_active = is_active === 'true' ? 1 : 0;
        }

        if (division_unit_id) {
            where.DivisionUnit = division_unit_id;
        }

        const { count, rows } = await Employee.findAndCountAll({
            where,
            limit: +limit,
            offset,
            order: [['EmpIdno', 'ASC']]
        });

        res.json({
            employees: rows.map(mapEmployee),
            total: count,
            totalPages: Math.ceil(count / limit),
            currentPage: +page
        });
    } catch (error) {
        console.error('Get employees error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

/* =======================
   GET BY ID
======================= */

export const getEmployeeById = async (req, res) => {
    try {
        const employee = await Employee.findOne({
            where: { id: req.params.id, deleted: 0 }
        });

        if (!employee) {
            return res.status(404).json({ error: 'Employee not found' });
        }

        res.json(mapEmployee(employee));
    } catch (error) {
        console.error('Get employee error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

/* =======================
   CREATE
======================= */

export const createEmployee = async (req, res) => {
    try {
        const {
            emp_code,
            first_name,
            last_name,
            division_unit,
            address,
            residence_postal_code,
            residence_landline,
            personal_email,
            password
        } = req.body;

        if (!emp_code || !first_name) {
            return res.status(400).json({ error: 'Employee code and First Name are required' });
        }

        const exists = await Employee.findOne({ where: { EmpIdno: emp_code } });
        if (exists) {
            return res.status(400).json({ error: 'Employee with this code already exists' });
        }

        const employee = await Employee.create({
            id: getUUID(),
            EmpIdno: emp_code,
            Name: `${first_name} ${last_name || ''}`.trim(),
            DivisionUnit: division_unit,
            CurentAddress: address,
            ResidencePostalCode: residence_postal_code,
            ResidenceLandline: residence_landline,
            PersonalEmailAddress: personal_email || null,
            password,
            is_active: 1,
            status: 1,
            deleted: 0
        });

        res.status(201).json({
            message: 'Employee created successfully',
            employee: mapEmployee(employee)
        });
    } catch (error) {
        console.error('Create employee error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

/* =======================
   UPDATE
======================= */

export const updateEmployee = async (req, res) => {
    try {
        const employee = await Employee.findByPk(req.params.id);
        if (!employee) {
            return res.status(404).json({ error: 'Employee not found' });
        }

        const b = req.body;
        const dbUpdates = {};

        if (b.emp_code !== undefined) dbUpdates.EmpIdno = b.emp_code;
        if (b.first_name || b.last_name) {
            const parts = (employee.Name || '').split(' ');
            dbUpdates.Name = `${b.first_name ?? parts[0]} ${b.last_name ?? parts.slice(1).join(' ')}`.trim();
        }
        if (b.division_unit !== undefined) dbUpdates.DivisionUnit = b.division_unit;
        if (b.address !== undefined) dbUpdates.CurentAddress = b.address;
        if (b.residence_postal_code !== undefined) dbUpdates.ResidencePostalCode = b.residence_postal_code;
        if (b.residence_landline !== undefined) dbUpdates.ResidenceLandline = b.residence_landline;
        if (b.personal_email !== undefined) dbUpdates.PersonalEmailAddress = b.personal_email || null;
        if (b.password !== undefined) dbUpdates.password = b.password;
        if (b.is_active !== undefined) dbUpdates.is_active = b.is_active;

        await employee.update(dbUpdates);

        res.json({
            message: 'Employee updated successfully',
            employee: mapEmployee(employee)
        });
    } catch (error) {
        console.error('Update employee error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

/* =======================
   DELETE / RESTORE
======================= */

export const deleteEmployee = async (req, res) => {
    await Employee.update(
        { deleted: 1, is_active: 0 },
        { where: { id: req.params.id } }
    );
    res.json({ message: 'Employee deleted successfully' });
};

export const restoreEmployee = async (req, res) => {
    await Employee.update(
        { deleted: 0, is_active: 1 },
        { where: { id: req.params.id } }
    );
    res.json({ message: 'Employee restored successfully' });
};

/* =======================
   LOGIN
======================= */

export const loginEmployee = async (req, res) => {
    const { emp_code, password } = req.body;

    const employee = await Employee.findOne({
        where: { EmpIdno: emp_code, deleted: 0, is_active: 1 }
    });

    if (!employee) {
        return res.status(401).json({ error: 'Invalid employee code' });
    }

    if (employee.password && employee.password !== password) {
        return res.status(401).json({ error: 'Invalid password' });
    }

    const unit = employee.DivisionUnit
        ? await Unit.findOne({ where: { name: employee.DivisionUnit } })
        : null;

    const token = jwt.sign(
        { id: employee.id, emp_code, role: 'employee' },
        process.env.JWT_SECRET || 'secret',
        { expiresIn: '24h' }
    );

    res.json({
        message: 'Login successful',
        token,
        employee: {
            id: employee.id,
            emp_code,
            unit_id: unit?.id || null,
            unit_name: unit?.name || null
        }
    });
};

/* =======================
   BULK UPLOAD (FIXED)
======================= */

export const bulkUploadEmployees = async (req, res) => {
    const transaction = await sequelize.transaction();
    try {
        if (!req.file) {
            await transaction.rollback();
            return res.status(400).json({ error: 'No file uploaded' });
        }

        const rows = parseExcel(req.file.path);
        if (!rows || !rows.length) {
            await transaction.rollback();
            return res.status(400).json({ error: 'Excel file is empty' });
        }

        const results = {
            total_processed: rows.length,
            success: 0,
            failed: 0,
            errors: []
        };

        for (let i = 0; i < rows.length; i++) {
            const row = rows[i];
            try {
                const empCode = String(row['Emp Id no'] || '').trim();
                if (!empCode) throw new Error('Emp Id no is required');

                const empData = {
                    EmpIdno: empCode,
                    Name: row['Name']?.toString().trim() || null,
                    DivisionUnit: row['Division / Unit']?.toString().trim() || null,
                    PersonalEmailAddress: row['Personal Email Address']?.toString().trim() || null,
                    CurentAddress: row['Curent Address']?.toString().trim() || null,
                    ResidencePostalCode: row['Residence Postal Code']?.toString().trim() || null,
                    ResidenceLandline: row['Residence - Landline']?.toString().trim() || null,
                    password: '',
                    is_active: 1,
                    status: 1,
                    deleted: 0,
                    del_tag: 0
                };

                const existing = await Employee.findOne({
                    where: { EmpIdno: empCode },
                    transaction
                });

                if (existing) {
                    await existing.update(empData, { transaction });
                } else {
                    await Employee.create(
                        { id: getUUID(), ...empData },
                        { transaction }
                    );
                }

                results.success++;
            } catch (err) {
                results.failed++;
                results.errors.push({ row: i + 2, error: err.message });
            }
        }

        await transaction.commit();
        res.json({ message: 'Bulk upload completed', results });

    } catch (err) {
        await transaction.rollback();
        console.error('Bulk upload error:', err);
        res.status(500).json({ error: err.message });
    }
};

/* =======================
   GLOBAL PASSWORD
======================= */

export const setGlobalPassword = async (req, res) => {
    const { password } = req.body;
    if (!password) return res.status(400).json({ error: 'Password is required' });

    await Employee.update({ password }, { where: { deleted: 0 } });
    res.json({ message: 'Global password set successfully' });
};
