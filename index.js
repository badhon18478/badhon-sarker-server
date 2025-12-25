// server.js - Main server file
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
require('dotenv').config();

const app = express();

/* ==================== MIDDLEWARE ==================== */
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

/* ==================== MONGODB CONNECT ==================== */
const MONGODB_URI = process.env.MONGODB_URI;
if (!MONGODB_URI) {
  console.error('❌ MONGODB_URI is missing in .env');
  process.exit(1);
}

mongoose
  .connect(MONGODB_URI)
  .then(() => console.log('✅ MongoDB Connected'))
  .catch(err => {
    console.error('❌ MongoDB Connection Error:', err);
    process.exit(1);
  });

/* ==================== FEEDBACK SCHEMA ==================== */
const feedbackSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      match: /^\S+@\S+\.\S+$/,
    },
    rating: {
      type: Number,
      required: true,
      min: 1,
      max: 5,
    },
    message: {
      type: String,
      required: true,
      trim: true,
      minlength: 10,
      maxlength: 1000,
    },
    isApproved: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true }
);

feedbackSchema.index({ createdAt: -1 });
feedbackSchema.index({ isApproved: 1 });

const Feedback = mongoose.model('Feedback', feedbackSchema);

/* ==================== API ROUTES ==================== */

// Get approved feedbacks (pagination)
app.get('/api/feedback', async (req, res) => {
  try {
    const limit = Math.max(parseInt(req.query.limit) || 10, 1);
    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const skip = (page - 1) * limit;

    const [data, total] = await Promise.all([
      Feedback.find({ isApproved: true })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .select('-__v'),
      Feedback.countDocuments({ isApproved: true }),
    ]);

    res.json({
      success: true,
      data,
      pagination: {
        total,
        page,
        limit,
        pages: Math.ceil(total / limit),
      },
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

// Submit feedback
app.post('/api/feedback', async (req, res) => {
  try {
    const feedback = await Feedback.create(req.body);

    res.status(201).json({
      success: true,
      message: 'Feedback submitted, waiting for approval',
      data: feedback,
    });
  } catch (err) {
    if (err.name === 'ValidationError') {
      return res.status(400).json({
        success: false,
        errors: Object.values(err.errors).map(e => e.message),
      });
    }
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

// Feedback stats
app.get('/api/feedback/stats', async (req, res) => {
  try {
    const [total, approved, pending, avgRating, distribution] =
      await Promise.all([
        Feedback.countDocuments(),
        Feedback.countDocuments({ isApproved: true }),
        Feedback.countDocuments({ isApproved: false }),
        Feedback.aggregate([
          { $match: { isApproved: true } },
          { $group: { _id: null, avg: { $avg: '$rating' } } },
        ]),
        Feedback.aggregate([
          { $match: { isApproved: true } },
          { $group: { _id: '$rating', count: { $sum: 1 } } },
          { $sort: { _id: 1 } },
        ]),
      ]);

    res.json({
      success: true,
      data: {
        total,
        approved,
        pending,
        averageRating: avgRating[0]?.avg?.toFixed(2) || 0,
        ratingDistribution: distribution,
      },
    });
  } catch {
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

/* ==================== ADMIN ROUTES ==================== */

// Get all feedbacks
app.get('/api/admin/feedback', async (req, res) => {
  const filter =
    req.query.status === 'approved'
      ? { isApproved: true }
      : req.query.status === 'pending'
      ? { isApproved: false }
      : {};

  const data = await Feedback.find(filter)
    .sort({ createdAt: -1 })
    .select('-__v');

  res.json({ success: true, data });
});

// Approve feedback
app.patch('/api/admin/feedback/:id/approve', async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return res.status(400).json({ success: false, message: 'Invalid ID' });
  }

  const feedback = await Feedback.findByIdAndUpdate(
    req.params.id,
    { isApproved: true },
    { new: true }
  );

  if (!feedback) {
    return res.status(404).json({ success: false, message: 'Not found' });
  }

  res.json({ success: true, data: feedback });
});

// Delete feedback
app.delete('/api/admin/feedback/:id', async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return res.status(400).json({ success: false, message: 'Invalid ID' });
  }

  const deleted = await Feedback.findByIdAndDelete(req.params.id);
  if (!deleted) {
    return res.status(404).json({ success: false, message: 'Not found' });
  }

  res.json({ success: true, message: 'Deleted successfully' });
});

/* ==================== HEALTH ==================== */
app.get('/health', (_, res) =>
  res.json({ success: true, status: 'OK', time: new Date() })
);

/* ==================== 404 ==================== */
app.use((req, res) =>
  res.status(404).json({ success: false, message: 'Route not found' })
);

/* ==================== START SERVER ==================== */
const PORT = process.env.PORT || 5000;
app.listen(PORT, () =>
  console.log(`🚀 Server running on http://localhost:${PORT}`)
);
