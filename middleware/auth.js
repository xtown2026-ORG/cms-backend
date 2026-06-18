import jwt from 'jsonwebtoken';

const getTokenFromRequest = (req) => {
  const authHeader = req.headers.authorization || '';
  const parts = authHeader.split(' ');
  if (parts.length === 2 && parts[0].toLowerCase() === 'bearer') {
    return parts[1];
  }
  return null;
};

export const requireAuth = (req, res, next) => {
  const token = getTokenFromRequest(req);

  if (!token) {
    return res.status(401).json({ error: 'Unauthorized: No token provided' });
  }

  try {
    const secret = process.env.JWT_SECRET || 'change_this_secret';
    const payload = jwt.verify(token, secret);

    req.userId = payload.id;
    req.userRole = payload.role;
    req.userUnitId = payload.unit_id;
    req.empCode = payload.emp_code;

    next();
  } catch (error) {
    console.error('JWT verification failed:', error.message);
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
};

// Optional Auth: Process token if present, otherwise proceed as Guest
export const checkAuth = (req, res, next) => {
  const token = getTokenFromRequest(req);

  if (!token) {
    return next();
  }

  try {
    const secret = process.env.JWT_SECRET || 'change_this_secret';
    const payload = jwt.verify(token, secret);

    req.userId = payload.id;
    req.userRole = payload.role;
    req.userUnitId = payload.unit_id;
    req.empCode = payload.emp_code;

    next();
  } catch (error) {
    console.error('Optional JWT verification failed:', error.message);
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
};

// Guard: Permit specific roles
export const authorize = (allowedRoles = []) => {
  return (req, res, next) => {
    if (!req.userRole) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const currentRole = req.userRole.toLowerCase().trim();
    const normalizedAllowed = allowedRoles.map(r => r.toLowerCase().trim());

    console.log(`[AUTH] Checking role: "${currentRole}" against allowed: ${JSON.stringify(normalizedAllowed)}`);

    // Admin always has super-access (unless strictly scoped, but for role checks, admin is supreme)
    if (['admin', 'super_admin', 'superuser'].includes(currentRole)) {
      console.log(`[AUTH] Access granted (Supreme Admin)`);
      return next();
    }

    if (normalizedAllowed.includes(currentRole)) {
      console.log(`[AUTH] Access granted (Allowed Role)`);
      return next();
    }

    console.log(`[AUTH] Access denied (403 Forbidden)`);
    return res.status(403).json({ error: 'Forbidden: Insufficient permissions' });
  };
};

// Guard: Enforce limit to assigned unit
export const ensureUnitAccess = (req, res, next) => {
  // Admin and Employees can access all units (Employees use query param enforcement in controller logic if needed)
  if (req.userRole === 'admin' || req.userRole === 'employee') {
    return next();
  }

  // If Guest (no userRole), allow proceeding. Controller should handle required params.
  if (!req.userRole) {
    return next();
  }

  // Non-admins must have a unit assigned
  if (!req.userUnitId) {
    return res.status(403).json({ error: 'Forbidden: No unit assigned to account' });
  }

  // Strictly enforce unit_id in query and body
  // This ensures that even if they try to pass another unit_id, it is overwritten
  if (req.query) {
    req.query.unit_id = req.userUnitId;
  }

  if (req.body && typeof req.body === 'object') {
    req.body.unit_id = req.userUnitId;
  }

  // Attach a flag for controllers to use in database queries (e.g. where: { ...req.dbUnitFilter })
  req.dbUnitFilter = { unit_id: req.userUnitId };

  next();
};

// Legacy Helpers (refactored to use new system)
export const requireAdmin = [requireAuth, authorize(['admin'])];
export const requireEmployee = [requireAuth, authorize(['employee', 'admin'])];
export const requireChef = [requireAuth, authorize(['chef', 'unit_admin', 'admin'])];
