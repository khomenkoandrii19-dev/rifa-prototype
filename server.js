const express = require('express');
const cors = require('cors');
const path = require('path');
const { v4: uuidv4 } = require('uuid');

const app = express();
app.use(cors());
app.use(express.json());

// ============================================
// IN-MEMORY DATABASE
// ============================================
const RESERVATION_TIMEOUT = 10 * 60 * 1000; // 10 minutes in ms

// Demo campaign
const campaigns = [{
  id: 'demo-campaign-001',
  name: 'Rifa Demo - iPhone 15 Pro',
  description: 'Concorra a um iPhone 15 Pro Max 256GB!',
  prize_description: 'iPhone 15 Pro Max 256GB Titanio Natural',
  total_numbers: 100,
  price_per_number: 25.00,
  status: 'active',
  created_at: new Date().toISOString()
}];

// Numbers storage
const numbers = {};

// Initialize numbers for demo campaign
for (let i = 1; i <= 100; i++) {
  numbers[`demo-campaign-001:${i}`] = {
    number: i,
    status: 'available',
    sessionId: null,
    reservedAt: null
  };
}

// Locks for concurrency control
const locks = new Map();

// ============================================
// HELPER FUNCTIONS
// ============================================

function acquireLock(key) {
  if (locks.has(key)) {
    return false;
  }
  locks.set(key, Date.now());
  return true;
}

function releaseLock(key) {
  locks.delete(key);
}

function getNumberKey(campaignId, num) {
  return `${campaignId}:${num}`;
}

function cleanupExpiredReservations() {
  const now = Date.now();
  for (const [key, data] of Object.entries(numbers)) {
    if (data.status === 'reserved' && data.reservedAt) {
      if (now - data.reservedAt > RESERVATION_TIMEOUT) {
        data.status = 'available';
        data.sessionId = null;
        data.reservedAt = null;
        console.log(`Released expired reservation: ${key}`);
      }
    }
  }
}

// Run cleanup every 30 seconds
setInterval(cleanupExpiredReservations, 30000);

// ============================================
// API ROUTES
// ============================================

// Get all campaigns
app.get('/api/campaigns', (req, res) => {
  cleanupExpiredReservations();

  const result = campaigns.map(c => {
    let soldCount = 0;
    let reservedCount = 0;

    for (let i = 1; i <= c.total_numbers; i++) {
      const key = getNumberKey(c.id, i);
      if (numbers[key].status === 'sold') soldCount++;
      if (numbers[key].status === 'reserved') reservedCount++;
    }

    return {
      ...c,
      sold_count: soldCount,
      reserved_count: reservedCount
    };
  });

  res.json(result);
});

// Get campaign details with numbers
app.get('/api/campaigns/:id', (req, res) => {
  cleanupExpiredReservations();

  const { id } = req.params;
  const campaign = campaigns.find(c => c.id === id);

  if (!campaign) {
    return res.status(404).json({ error: 'Campaign not found' });
  }

  const numberList = [];
  for (let i = 1; i <= campaign.total_numbers; i++) {
    const key = getNumberKey(id, i);
    const data = numbers[key];
    numberList.push({
      number: data.number,
      status: data.status,
      effective_status: data.status
    });
  }

  res.json({
    campaign,
    numbers: numberList
  });
});

// Reserve numbers
app.post('/api/reserve', (req, res) => {
  cleanupExpiredReservations();

  const { campaignId, numbers: requestedNumbers, sessionId } = req.body;

  if (!campaignId || !requestedNumbers || !Array.isArray(requestedNumbers) || requestedNumbers.length === 0) {
    return res.status(400).json({ error: 'Invalid request' });
  }

  const campaign = campaigns.find(c => c.id === campaignId);
  if (!campaign) {
    return res.status(404).json({ error: 'Campaign not found' });
  }

  // Try to acquire locks for all numbers
  const lockedKeys = [];
  const failedNumbers = [];

  for (const num of requestedNumbers) {
    const key = getNumberKey(campaignId, num);
    if (acquireLock(key)) {
      lockedKeys.push(key);
    } else {
      failedNumbers.push(num);
    }
  }

  // If any lock failed, release all and return error
  if (failedNumbers.length > 0) {
    lockedKeys.forEach(releaseLock);
    return res.status(409).json({
      error: 'Numbers unavailable',
      unavailableNumbers: failedNumbers,
      message: `Os números ${failedNumbers.join(', ')} estão sendo processados por outro usuário. Tente novamente.`
    });
  }

  // Check if all numbers are available
  const unavailable = [];
  for (const num of requestedNumbers) {
    const key = getNumberKey(campaignId, num);
    const data = numbers[key];

    if (data.status === 'sold') {
      unavailable.push(num);
    } else if (data.status === 'reserved' && data.sessionId !== sessionId) {
      unavailable.push(num);
    }
  }

  if (unavailable.length > 0) {
    lockedKeys.forEach(releaseLock);
    return res.status(409).json({
      error: 'Numbers unavailable',
      unavailableNumbers: unavailable,
      message: `Os números ${unavailable.join(', ')} não estão disponíveis`
    });
  }

  // Reserve all numbers
  const now = Date.now();
  for (const num of requestedNumbers) {
    const key = getNumberKey(campaignId, num);
    numbers[key] = {
      number: num,
      status: 'reserved',
      sessionId: sessionId,
      reservedAt: now
    };
  }

  // Release locks
  lockedKeys.forEach(releaseLock);

  const totalAmount = campaign.price_per_number * requestedNumbers.length;

  console.log(`Reserved numbers ${requestedNumbers.join(', ')} for session ${sessionId.substring(0, 8)}`);

  res.json({
    success: true,
    reservationId: uuidv4(),
    numbers: requestedNumbers,
    totalAmount: totalAmount,
    expiresIn: RESERVATION_TIMEOUT / 1000,
    message: `${requestedNumbers.length} número(s) reservado(s) com sucesso! Você tem 10 minutos para completar o pagamento.`
  });
});

// Confirm payment
app.post('/api/confirm-payment', (req, res) => {
  const { campaignId, numbers: requestedNumbers, sessionId } = req.body;

  const notReservedByUser = [];
  for (const num of requestedNumbers) {
    const key = getNumberKey(campaignId, num);
    const data = numbers[key];

    if (data.status !== 'reserved' || data.sessionId !== sessionId) {
      notReservedByUser.push(num);
    }
  }

  if (notReservedByUser.length > 0) {
    return res.status(400).json({
      error: 'Invalid reservation',
      message: 'Alguns números não estão mais reservados para você. A reserva pode ter expirado.'
    });
  }

  // Confirm purchase
  for (const num of requestedNumbers) {
    const key = getNumberKey(campaignId, num);
    numbers[key] = {
      number: num,
      status: 'sold',
      sessionId: sessionId,
      reservedAt: null,
      purchasedAt: Date.now()
    };
  }

  console.log(`Confirmed payment for numbers ${requestedNumbers.join(', ')} by session ${sessionId.substring(0, 8)}`);

  res.json({
    success: true,
    message: `Pagamento confirmado! Você comprou os números: ${requestedNumbers.join(', ')}`,
    numbers: requestedNumbers
  });
});

// Health check
app.get('/api/health', (req, res) => {
  res.json({
    status: 'healthy',
    timestamp: new Date().toISOString(),
    mode: 'in-memory'
  });
});

// ============================================
// SERVE STATIC FRONTEND
// ============================================
const frontendPath = path.join(__dirname, 'frontend', 'out');

// Serve static files
app.use(express.static(frontendPath));

// Handle client-side routing - serve index.html for all non-API routes
app.get('*', (req, res) => {
  if (!req.path.startsWith('/api')) {
    res.sendFile(path.join(frontendPath, 'index.html'));
  }
});

// ============================================
// START SERVER
// ============================================
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`
╔════════════════════════════════════════════════════════════╗
║                                                            ║
║   🎰 Rifa Fullstack Server Running!                       ║
║                                                            ║
║   URL: http://localhost:${PORT}                              ║
║   API: http://localhost:${PORT}/api                          ║
║                                                            ║
╚════════════════════════════════════════════════════════════╝
  `);
});
