const jwt = require('jsonwebtoken');

// Populates req.user if a valid Bearer token is present; otherwise passes through.
const optionalAuth = (req, _res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return next();

  try {
    const decoded = jwt.verify(authHeader.split(' ')[1], process.env.JWT_SECRET);
    req.user = {
      id: decoded.id,
      role: decoded.role,
      name: decoded.name,
      email: decoded.email,
    };
  } catch {
    // Invalid token on an optional-auth route is not an error; just proceed unauthenticated.
  }
  next();
};

module.exports = optionalAuth;
