const ipRequestCounts = new Map();

// Cleanup old entries every minute to prevent memory leak
setInterval(() => {
  const now = Date.now();
  for (const [ip, data] of ipRequestCounts.entries()) {
    if (now - data.windowStart > 60000) {
      ipRequestCounts.delete(ip);
    }
  }
}, 60000);

const rateLimiter = (maxRequests = 20, windowMs = 60000) => {
  return (req, res, next) => {
    // Get client IP address
    const ip = req.ip || req.headers['x-forwarded-for'] || req.socket.remoteAddress;
    const now = Date.now();

    if (!ipRequestCounts.has(ip)) {
      ipRequestCounts.set(ip, {
        count: 1,
        windowStart: now,
      });
      return next();
    }

    const ipData = ipRequestCounts.get(ip);
    
    // Check if window has expired
    if (now - ipData.windowStart > windowMs) {
      ipData.count = 1;
      ipData.windowStart = now;
      return next();
    }

    // Check rate limit threshold
    if (ipData.count >= maxRequests) {
      return res.status(429).json({
        message: 'Too many requests. Please try again later.',
      });
    }

    ipData.count += 1;
    next();
  };
};

module.exports = rateLimiter;
