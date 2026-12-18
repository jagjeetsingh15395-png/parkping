require('dotenv').config();
const http = require('http');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const rateLimit = require('express-rate-limit');
const connectDB = require('./config/db');
const authRoutes = require('./routes/authRoutes');
const vehicleRoutes = require('./routes/vehicleRoutes');
const qrRoutes = require('./routes/qrRoutes');
const paymentRoutes = require('./routes/paymentRoutes');
const pushRoutes = require('./routes/pushRoutes');
const { attachRealtime } = require('./utils/realtime');
const { notFound, errorHandler } = require('./middleware/errorMiddleware');

const app = express();
app.use(helmet());
app.use(cors({ origin: process.env.CLIENT_URL || true, credentials: true }));
app.use(express.json());
app.use(cookieParser());
app.use(rateLimit({ windowMs: 15 * 60 * 1000, max: 100 }));
app.get('/api/health', (req, res) => res.json({ status: 'ok' }));
app.use('/api/auth', authRoutes);
app.use('/api/vehicles', vehicleRoutes);
app.use('/api/qr', qrRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/push', pushRoutes);
app.use(notFound);
app.use(errorHandler);

const port = process.env.PORT || 5000;
const server = http.createServer(app);
attachRealtime(server);

if (require.main === module) {
  connectDB().then(() => server.listen(port, () => console.log(`Server running on port ${port}`))).catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}

module.exports = app;
